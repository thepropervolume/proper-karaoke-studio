const { execFile } = require('node:child_process');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const runFile = promisify(execFile);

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

function safeDiagnostic(value) {
  return (typeof value === 'string' ? value : '')
    .replace(/https?:\/\/[^\s<>'"]+/gi, '[URL]')
    .replace(/\b(Authorization|Cookie|Set-Cookie)\s*:[^\r\n]*/gi, '$1: [redacted]')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ')
    .split('\n').map(line => line.trim()).filter(Boolean).slice(-3).join(' ').slice(-1400);
}

async function runTool(executable, args, { cwd, label, timeout, installHint }) {
  try {
    const { stdout } = await runFile(executable, args, {
      cwd, timeout, maxBuffer: 256 * 1024, windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    return stdout;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EACCES' || error.code === 'EPERM') {
      throw new Error('Could not start ' + label + '. ' + installHint);
    }
    if (error.killed) throw new Error(label + ' timed out. Try again or use a local audio file.');
    // execFile's own message contains the full command, including signed URLs.
    const diagnostic = safeDiagnostic(error.stderr);
    const hint = label === 'yt-dlp' && /no such option|unrecognized arguments/i.test(diagnostic) ? ' Update yt-dlp to a current release.' : '';
    throw new Error(label + ' failed' + (diagnostic ? '. ' + diagnostic + hint : '. Check the source and executable, then try again.'));
  }
}

async function songFile(file) {
  const result = await fs.lstat(file).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  return result?.isFile() && result.size > 44;
}

/** Download one recording and publish a portable WAV only after successful decoding. */
async function downloadSongAudio({ url, directory, ytDlpPath = 'yt-dlp', ffmpegPath = 'ffmpeg' }) {
  const source = validateSongUrl(url);
  const downloader = commandPath(ytDlpPath);
  const ffmpeg = commandPath(ffmpegPath);
  const outputDirectory = path.resolve(directory);
  await fs.mkdir(outputDirectory, { recursive: true });
  const output = path.join(outputDirectory, 'source.wav');
  if (await fs.lstat(output).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  })) throw new Error('The output directory already contains source.wav. Choose another directory.');
  const work = await fs.mkdtemp(path.join(outputDirectory, '.tpv-source-'));
  const options = { cwd: work, label: 'FFmpeg', timeout: 300_000, installHint: 'Install FFmpeg or pass --ffmpeg with its executable path.' };
  try {
    await runTool(ffmpeg, ['-version'], options);
    // A fresh directory and fixed template keep provider titles out of the filesystem.
    const filenames = await runTool(downloader, [
      '--ignore-config', '--no-plugin-dirs', '--js-runtimes', 'node',
      '--no-playlist', '--playlist-items', '1', '--match-filters', '!is_live',
      '--socket-timeout', '20', '--retries', '3', '--fragment-retries', '3',
      '--quiet', '--no-progress', '--no-simulate', '--format', 'bestaudio/best',
      '--output', 'download.%(ext)s', '--print', 'after_move:filepath',
      ...(/[/\\]/.test(ffmpeg) ? ['--ffmpeg-location', ffmpeg] : []), '--', source,
    ], { cwd: work, label: 'yt-dlp', timeout: 900_000, installHint: 'Install a current yt-dlp release or pass --yt-dlp with its executable path.' });
    const files = filenames.trim().split(/\r?\n/);
    if (files.length !== 1 || !files[0]) {
      throw new Error('yt-dlp did not download a single recording. Choose a direct song link to a finished recording.');
    }
    const downloaded = path.resolve(work, files[0]);
    if (path.dirname(downloaded) !== work || !/^download\.[a-z0-9]+$/i.test(path.basename(downloaded)) || !await songFile(downloaded)) {
      throw new Error('yt-dlp did not return a readable recording in the download folder.');
    }
    const wav = path.join(work, 'source.wav');
    await runTool(ffmpeg, ['-v', 'error', '-nostdin', '-n', '-abort_on', 'empty_output', '-protocol_whitelist', 'file', '-i', downloaded,
      '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1', '-c:a', 'pcm_s16le', wav], options);
    if (!await songFile(wav)) throw new Error('The recording did not contain decodable audio.');
    try {
      await fs.link(wav, output);
    } catch (error) {
      if (!['ENOTSUP', 'EPERM', 'EOPNOTSUPP'].includes(error.code)) throw error;
      await fs.copyFile(wav, output, constants.COPYFILE_EXCL);
    }
    return output;
  } finally {
    await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }
}

module.exports = { validateSongUrl, downloadSongAudio };
