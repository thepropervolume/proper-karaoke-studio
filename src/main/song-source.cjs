const { execFile, spawn } = require('node:child_process');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { portableMediaBase } = require('./media-filename.cjs');

const runFile = promisify(execFile);
const mediaFolder = 'media-tools';

function validateSongUrl(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  const url = URL.parse(text);
  if (text.length > 8192 || /[\x00-\x1f\x7f]/.test(text) || !/^https?:\/\//i.test(text)
    || !url?.hostname || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Provide an HTTP or HTTPS song URL supported by yt-dlp.');
  }
  if (url.username || url.password) throw new Error('Use a song URL without an embedded username or password.');
  return url.href;
}

function commandPath(value) {
  return /[/\\]/.test(value) ? path.resolve(value) : value;
}

async function resolveYtDlp(explicit, { resources = process.resourcesPath, moduleDirectory = __dirname,
  env = process.env, platform = process.platform } = {}) {
  const override = explicit?.trim() || env.KARASTUDIO_YT_DLP?.trim();
  if (override) return commandPath(override);
  const name = platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  // Electron Node mode may omit resourcesPath. The packaged CLI is next to media-tools.
  for (const root of new Set([resources, moduleDirectory].filter(Boolean))) {
    const candidate = path.join(root, mediaFolder, name);
    try {
      if (!(await fs.stat(candidate)).isFile()) continue;
      await fs.access(candidate, constants.X_OK);
      return candidate;
    } catch { /* Unpackaged source builds can use a local PATH installation. */ }
  }
  return 'yt-dlp';
}

function mediaEnvironment() {
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
  for (const key of Object.keys(env)) {
    if (/(?:_KEY|_SECRET|_TOKEN|ACCESSTOKEN|_PASSWORD|_CREDENTIALS?)$/i.test(key)) delete env[key];
  }
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  return env;
}

function safeDiagnostic(value) {
  return (typeof value === 'string' ? value : '')
    .replace(/https?:\/\/[^\s<>'"]+/gi, '[URL]')
    .replace(/\b(Authorization|Cookie|Set-Cookie)\s*:[^\r\n]*/gi, '$1: [redacted]')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ')
    .split('\n').map(line => line.trim()).filter(Boolean).slice(-3).join(' ').slice(-1400);
}

const canceled = () => Object.assign(new Error('Song import canceled.'), { code: 'ABORT_ERR' });

function stopTool(child, windows, detached) {
  if (!child.pid) return Promise.resolve(true);
  if (!windows) {
    if (!detached) { child.kill('SIGKILL'); return Promise.resolve(false); }
    try { process.kill(-child.pid, 'SIGKILL'); return Promise.resolve(true); }
    catch (error) { return Promise.resolve(error.code === 'ESRCH'); }
  }
  // Follow Booth's process-tree cancellation so a spawned FFmpeg or JS runtime also stops.
  const root = process.env.SystemRoot;
  const taskkill = path.join(root && path.isAbsolute(root) ? root : 'C:\\Windows', 'System32', 'taskkill.exe');
  return runFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3500 })
    .then(() => true, () => { child.kill(); return false; });
}

function runTool(executable, args, { cwd, label, timeout, installHint, signal, env }) {
  if (signal?.aborted) return Promise.reject(canceled());
  return new Promise((resolve, reject) => {
    const windows = process.platform === 'win32';
    const detached = !windows && Boolean(signal);
    const child = spawn(executable, args, { cwd, env, windowsHide: true, detached, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [];
    let size = 0, stderr = '', stopping, reason, startError, grace, finished = false;
    const finish = (error, cleanupSafe = true) => {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      clearTimeout(grace);
      signal?.removeEventListener('abort', abort);
      if (error) reject(Object.assign(error, { cleanupSafe }));
      else resolve(Buffer.concat(stdout).toString('utf8'));
    };
    const stop = error => {
      if (stopping || finished) return;
      reason = error;
      stopping = stopTool(child, windows, detached);
      grace = setTimeout(() => { child.kill(); finish(reason, false); }, 5000);
    };
    const abort = () => stop(canceled());
    const deadline = setTimeout(() => stop(new Error(label + ' timed out. Try again or use a local audio file.')), timeout);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    child.stdout.on('data', chunk => {
      if (stopping) return;
      size += chunk.length;
      if (size > 256 * 1024) stop(new Error(label + ' returned too much metadata. Choose a single recording.'));
      else stdout.push(chunk);
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
    child.once('error', error => { startError = error; });
    child.once('close', async code => {
      if (stopping) { finish(reason, await stopping); return; }
      if (startError) { finish(new Error('Could not start ' + label + '. ' + installHint)); return; }
      if (code === 0) { finish(); return; }
      const diagnostic = safeDiagnostic(stderr);
      const hint = label === 'yt-dlp' && /no such option|unrecognized arguments/i.test(diagnostic) ? ' Update yt-dlp to a current release.' : '';
      finish(new Error(label + ' failed' + (diagnostic ? '. ' + diagnostic + hint : '. Check the source and executable, then try again.')));
    });
  });
}

async function songFile(file) {
  const result = await fs.lstat(file).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  return result?.isFile() && result.size > 44;
}

function importedText(value) {
  if (typeof value !== 'string') return '';
  // A provider page title can be the original link. Keep signed URLs out of project metadata and filenames.
  return value.replace(/https?:\/\/[^\s<>"']+/gi, '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 300);
}

function songImportDetails(metadata = {}, input = {}) {
  const track = importedText(metadata.track);
  const pageTitle = importedText(metadata.title);
  const artist = importedText(metadata.artist) || (Array.isArray(metadata.artists)
    ? importedText(metadata.artists.slice(0, 12).map(importedText).filter(Boolean).join(', ')) : '');
  const overrideTitle = importedText(input.title);
  const overrideArtist = importedText(input.artist);
  return { title: overrideTitle || track || pageTitle || 'Imported Song', artist: overrideArtist || artist,
    suggestedDetails: !(overrideTitle || track) || !(overrideArtist || artist) };
}

function songBaseName({ artist, title }, maxBytes) {
  return portableMediaBase([importedText(artist), importedText(title)].filter(Boolean).join(' - '), 'Imported Song', maxBytes);
}

function readRecording(stdout) {
  const lines = stdout.trim().split(/\r?\n/);
  if (lines.length === 1) {
    try {
      const record = JSON.parse(lines[0]);
      if (typeof record?.filepath === 'string') return record;
    } catch { /* Reject unexpected downloader output without exposing provider data. */ }
  }
  throw new Error('yt-dlp did not download a single recording. Choose a direct song link to a finished recording.');
}

/** Download one recording, returning only the small metadata subset needed for the project. */
async function downloadSongRecording({ url, directory, artist, title, ytDlpPath, ffmpegPath = 'ffmpeg', signal, onProgress, singleOnly = false }) {
  const source = validateSongUrl(url);
  const downloader = await resolveYtDlp(ytDlpPath);
  const ffmpeg = commandPath(ffmpegPath);
  const outputDirectory = path.resolve(directory);
  await fs.mkdir(outputDirectory, { recursive: true });
  // yt-dlp can report the physical working directory when the chosen folder is an alias.
  const work = await fs.mkdtemp(path.join(await fs.realpath(outputDirectory), '.tpv-source-'));
  const env = mediaEnvironment();
  const options = { cwd: work, label: 'FFmpeg', signal, env, timeout: 300_000, installHint: 'Install FFmpeg or select its executable.' };
  let cleanupSafe = true;
  try {
    await runTool(ffmpeg, ['-version'], options);
    onProgress?.('Downloading audio…');
    // A fresh directory and fixed template keep provider titles out of the filesystem.
    const info = readRecording(await runTool(downloader, [
      '--ignore-config', '--no-plugin-dirs', '--no-js-runtimes', '--js-runtimes', `node:${process.execPath}`, '--no-remote-components',
      '--no-playlist', '--playlist-items', '1', '--match-filters', '!is_live',
      '--socket-timeout', '20', '--retries', '3', '--fragment-retries', '3',
      '--quiet', '--no-progress', '--no-simulate', '--format', 'bestaudio/best',
      '--output', 'download.%(ext)s', '--print', 'after_move:%(.{filepath,track,title,artist,artists,playlist_id,playlist_index,playlist_count})j',
      ...(/[/\\]/.test(ffmpeg) ? ['--ffmpeg-location', ffmpeg] : []), '--', source,
    ], { cwd: work, signal, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, label: 'yt-dlp', timeout: 900_000,
      installHint: 'Reinstall KaraStudio or select a current yt-dlp executable.' }));
    if (singleOnly && (info.playlist_id || Number.isInteger(info.playlist_index) || info.playlist_count > 1)) {
      throw new Error('This link points to a playlist. Paste a link to the individual recording.');
    }
    const downloaded = path.resolve(work, info.filepath);
    if (path.dirname(downloaded) !== work || !/^download\.[a-z0-9]+$/i.test(path.basename(downloaded)) || !await songFile(downloaded)) {
      throw new Error('yt-dlp did not return a readable recording in the download folder.');
    }
    const details = songImportDetails(info, { artist, title });
    const filename = songBaseName(details) + '.wav';
    const output = path.join(outputDirectory, filename);
    if (await fs.lstat(output).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    })) throw Object.assign(new Error('The output directory already contains ' + filename + '. Choose another directory.'), { code: 'EEXIST' });
    const wav = path.join(work, 'decoded.wav');
    onProgress?.('Preparing WAV…');
    await runTool(ffmpeg, ['-v', 'error', '-nostdin', '-n', '-abort_on', 'empty_output', '-protocol_whitelist', 'file', '-i', downloaded,
      '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1', '-c:a', 'pcm_s16le', wav], options);
    if (!await songFile(wav)) throw new Error('The recording did not contain decodable audio.');
    if (signal?.aborted) throw canceled();
    await fs.link(wav, output).catch(error => {
      if (!['ENOTSUP', 'EPERM', 'EOPNOTSUPP'].includes(error.code)) throw error;
      return fs.copyFile(wav, output, constants.COPYFILE_EXCL);
    });
    return { audio: output, details };
  } catch (error) {
    cleanupSafe = error.cleanupSafe !== false;
    throw error;
  } finally {
    if (cleanupSafe) await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }
}

async function downloadSongAudio(request) { return (await downloadSongRecording(request)).audio; }

module.exports = { validateSongUrl, resolveYtDlp, downloadSongAudio, downloadSongRecording, songBaseName, songImportDetails };
