const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { MAXIMUM_LYRIC_TEXT_BYTES, validateLyricFormatOptions } = require('../domain/lyric-format.ts');
const { providerCredential } = require('./provider-credentials.cjs');

const runFile = promisify(execFile);
const sources = new Set(['all', 'lrclib', 'liblrc', 'genius']);
const lyricsScript = path.join('python', 'tpv_karaoke_lyrics.py');
const formatterScripts = ['tpv_karaoke_format_lyrics.py', 'tpv-ktools--karaoke-lyric-formatter.py'];

async function fileExists(file) {
  return fs.stat(file).then(info => info.isFile(), error => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  });
}

async function findLyricsScript(configuredHome) {
  const home = os.homedir();
  const requestedHome = configuredHome || process.env.TPV_KTOOLS_HOME;
  const dropboxFolders = [path.join(home, 'Dropbox'), path.join(home, 'Library', 'CloudStorage', 'Dropbox')];
  const roots = requestedHome ? [requestedHome] : dropboxFolders.map(folder => path.join(folder, 'Audio', 'Karaoke', 'Tools', 'ktools'));
  for (const root of roots) {
    const file = path.resolve(root, lyricsScript);
    if (await fileExists(file)) return file;
  }
  const where = requestedHome ? ` in ${path.resolve(requestedHome)}` : ' in the default Dropbox folders';
  throw new Error(`Could not find ${lyricsScript}${where}. Set TPV_KTOOLS_HOME to your ktools folder or specify the folder explicitly.`);
}

function requireText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

function readManifest(stdout, redact) {
  try {
    return JSON.parse(stdout, (_name, value) => typeof value === 'string' && redact ? redact(value) : value);
  } catch {
    return null;
  }
}

const interpreter = python => python || process.env.TPV_KTOOLS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

function toolOptions(signal, timeout, maxBuffer) {
  return {
    encoding: 'utf8', timeout, maxBuffer, windowsHide: true, signal,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' },
  };
}

/** Use the same Python entry point as the ktools Bash and PowerShell launchers. */
async function downloadLyrics({ artist, title, album, duration, source = 'all', outputDirectory, ktoolsHome, python, inputLyrics, noFormat, force, signal,
  resolveCredential = providerCredential }) {
  artist = requireText(artist, 'Artist');
  title = requireText(title, 'Song title');
  outputDirectory = path.resolve(requireText(outputDirectory, 'Output directory'));
  if (!sources.has(source)) throw new Error('Lyric source must be all, lrclib, liblrc, or genius.');
  if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0)) throw new Error('Lyric lookup duration must be a positive number of seconds.');
  const script = await findLyricsScript(ktoolsHome);
  const executable = interpreter(python);

  // Use one argument per option so song titles that start with a dash are accepted.
  const args = [script, '--quiet', '--json', `--artist=${artist}`, `--track=${title}`, `--output-dir=${outputDirectory}`, `--source=${source}`];
  if (album) args.push(`--album=${album}`);
  if (duration !== undefined) args.push(`--duration=${duration}`);
  if (inputLyrics) args.push(`--input-lyrics=${path.resolve(inputLyrics)}`);
  if (noFormat) args.push('--no-format');
  if (force) args.push('--force');

  const options = toolOptions(signal, 120_000, 2 * 1024 * 1024);
  const genius = source === 'genius' || source === 'all'
    ? await resolveCredential('genius', { optional: true }).catch(error => {
      // The optional Genius source must not prevent an uncredentialed LRCLIB lookup.
      if (source === 'genius') throw error;
      return null;
    }) : null;
  if (genius) options.env.GENIUS_ACCESS_TOKEN = genius.value;
  const redact = output => genius ? output.replaceAll(genius.value, '[redacted]') : output;
  let stdout;
  try {
    ({ stdout } = await runFile(executable, args, options));
  } catch (cause) {
    if (signal?.aborted) throw cause;
    if (cause.code === 'ENOENT') throw new Error('Could not start Python for ktools. Install Python 3.9+ or set TPV_KTOOLS_PYTHON to its executable.');
    if (cause.killed) throw new Error('The lyrics lookup timed out. Try again or select a single lyric source.');
    const failure = readManifest(cause.stdout, redact);
    if (failure?.success === false && Array.isArray(failure.errors)) {
      throw new Error(failure.errors.filter(item => typeof item === 'string').join('; ') || 'The lyrics lookup failed.');
    }
    const stderr = typeof cause.stderr === 'string' ? redact(cause.stderr).trim().slice(-1600) : '';
    throw new Error(stderr || `The ktools lyrics lookup failed (${cause.code || 'unknown error'}).`);
  }

  // Keep the provider's selection metadata and warnings intact for the editor and automation.
  const result = readManifest(stdout, redact);
  if (result?.success !== true || typeof result.plain_file !== 'string' || typeof result.manifest_file !== 'string') {
    throw new Error('The ktools lyrics command returned an invalid manifest.');
  }
  return result;
}

async function candidateText(file, directory) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('ktools did not return a lyric file.');
  const real = await fs.realpath(file);
  const relative = path.relative(directory, real);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('ktools returned a lyric file outside its temporary folder.');
  }
  const info = await fs.stat(real);
  if (!info.isFile() || info.size > MAXIMUM_LYRIC_TEXT_BYTES) throw new Error('ktools returned an invalid lyric file.');
  const bytes = await fs.readFile(real);
  if (bytes.length > MAXIMUM_LYRIC_TEXT_BYTES) throw new Error('The lyric file is too large.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  if (!text || text.includes('\0')) throw new Error('ktools returned no readable lyric text.');
  return { file: real, text };
}

const lookupLabel = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) : '';

/** Retrieve provider drafts in a private directory and format them without touching the project. */
async function lookupLyricDraft({ artist, title, format, ktoolsHome, python, signal, onProgress }) {
  artist = requireText(artist, 'Artist');
  title = requireText(title, 'Song title');
  if (artist.length > 300 || title.length > 300 || /[\x00-\x1f\x7f]/.test(artist + title)) {
    throw new Error('Enter an artist and song title of up to 300 characters each.');
  }
  const { minLength, targetLength, maxLength } = validateLyricFormatOptions(format);
  const lyrics = await findLyricsScript(ktoolsHome);
  let formatter;
  for (const name of formatterScripts) {
    const file = path.join(path.dirname(lyrics), name);
    if (await fileExists(file)) { formatter = file; break; }
  }
  signal?.throwIfAborted();
  const temp = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(temp, 'karastudio-lyric-lookup-'));
  try {
    onProgress?.('finding');
    const result = await downloadLyrics({ artist, title, outputDirectory: directory, ktoolsHome, python, noFormat: true, signal });
    signal?.throwIfAborted();
    onProgress?.('formatting');
    const results = Array.isArray(result.results) && result.results.length ? result.results.slice(0, 4) : [result];
    const candidates = [];
    const seen = new Set();
    let editionCount = 1;
    for (const record of results) {
      signal?.throwIfAborted();
      const raw = await candidateText(record?.plain_file, directory);
      let text = raw.text;
      let formatted = false;
      if (formatter) {
        try {
          const output = await runFile(interpreter(python), [
            formatter, raw.file, `--min-length=${minLength}`, `--target-length=${targetLength}`, `--max-length=${maxLength}`,
          ], toolOptions(signal, 30_000, MAXIMUM_LYRIC_TEXT_BYTES));
          const candidate = output.stdout.trim();
          if (candidate && !candidate.includes('\0')) { text = candidate; formatted = true; }
        } catch (error) {
          if (signal?.aborted) throw error;
          // The original draft is still available when a formatter cannot run.
        }
      }
      const meta = record?.metadata;
      const editions = meta?.selection?.text_version_count;
      if (Number.isSafeInteger(editions)) editionCount = Math.max(editionCount, editions);
      if (seen.has(text)) continue;
      seen.add(text);
      candidates.push({
        text, formatted, source: lookupLabel(record?.source) || 'ktools',
        track: lookupLabel(meta?.trackName) || title, artist: lookupLabel(meta?.artistName) || artist,
        album: lookupLabel(meta?.albumName), duration: Number.isFinite(meta?.duration) && meta.duration > 0 ? meta.duration : undefined,
      });
    }
    signal?.throwIfAborted();
    return { candidates, editionCount };
  } finally {
    if (path.dirname(directory) === temp) await fs.rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 }).catch(() => {});
  }
}

module.exports = { downloadLyrics, lookupLyricDraft };
