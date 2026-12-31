const { mediaMetadata } = require('../domain/song-metadata.ts');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { constants, createReadStream, createWriteStream, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { prepareExportImage } = require('./export-image.cjs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { stripVTControlCharacters } = require('node:util');
const yazl = require('yazl');
const { clickTrack, openingAudioExtensions, countInBeat } = require('../domain/opening-audio.ts');
const { CdgPlayer, cdgPacketsPerSecond, cdgByteLimit, cdgHeight, cdgPacketBytes, cdgWidth } = require('../domain/cdg.ts');
const { CdgEncoder, cdgExportFrameRate, cdgRgbFrameBytes } = require('../domain/cdg-encode.ts');
const { portableBackgroundPath } = require('../domain/project.ts');
const { cdgLyricColors, toAss, toTitleAss, toTitleFooterAss } = require('../domain/lyrics-formats.ts');
const { normalizeVideoPresentation, portableVideoPath, TITLE_BACKGROUND_EXTENSIONS, VIDEO_ANIMATION_EXTENSIONS, VIDEO_LOGO_EXTENSIONS, videoCountdownBar, videoPresentationAssets } = require('../domain/video-presentation.ts');
const { appendVideoPresentation, backdropInput, readVideoPresentation, decimal } = require('./video-export.cjs');
const { rasterizeSvgLogo } = require('./svg-logo.cjs');
const { normalizeVideoExportOptions, offsetExportLyrics, videoResolutions, videoQualities } = require('../domain/video-export-options.ts');
const { layoutLyrics, lyricFonts, normalizeLyricStyle, portableLyricFontPath } = require('../domain/lyric-style.ts');
const { hexColorOverBlack, normalizeHexColor } = require('../domain/brand-palette.ts');
const { describeLyricFont, fontFile } = require('./lyric-fonts.cjs');
const { separatorModels } = require('../domain/studio-options.json');
const { alignmentEngines, alignmentLanguageFor, isAlignmentEngine, isCloudAlignmentEngine } = require('../domain/alignment-engines.ts');
const { alignCloudLyrics, vultrMaximumBytes } = require('./cloud-alignment.cjs');
const { mediaUploadName } = require('./media-filename.cjs');
const { matchProviderWords } = require('../domain/forced-alignment.ts');
const { localSeparatorArgs } = require('./separation-options.cjs');
const { resolveSeparatorExecutable, normalizeEnsemble, runAudioSeparator } = require('./local-separator.cjs');
const { stemToolProgress } = require('./stem-separation.cjs');
const { DEFAULT_LYRIC_FORMAT_OPTIONS, normalizeLyricFormatOptions, validateLyricFormatOptions } = require('../domain/lyric-format.ts');
const { DEFAULT_SYLLABLE_MARKER, isSyllableMarker, validateSyllableMarker } = require('../domain/syllable-marker.ts');

const AUDIO_EXTENSIONS = new Set(openingAudioExtensions);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const BACKGROUND_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, '.gif', '.mp4']);
const ANIMATION_EXTENSIONS = new Set(VIDEO_ANIMATION_EXTENSIONS);
const LOGO_EXTENSIONS = new Set(VIDEO_LOGO_EXTENSIONS);
const cloudAdapter = adapter => adapter === 'dango' || adapter === 'mvsep' || adapter === 'gaudio';
const separationDefaults = {
  'audio-separator': { executable: 'audio-separator', model: 'UVR-MDX-NET-Inst_HQ_3.onnx' },
  demucs: { executable: 'demucs', model: 'htdemucs' },
  dango: { executable: '', model: '29' },
  mvsep: { executable: '', model: '40' },
  gaudio: { executable: '', model: 'gsep_music_shq_v1' },
};
const { isStudioUpdateMode } = require('../domain/desktop-update-preference.ts');

const defaultSettings = {
  ...normalizeVideoExportOptions(),
  ffmpegPath: 'ffmpeg', separatorAdapter: 'audio-separator', separatorExecutable: 'audio-separator', separatorModel: 'UVR-MDX-NET-Inst_HQ_3.onnx',
  lyricAlignerExecutable: '', alignmentEngine: 'whisperx', alignmentLanguage: 'en', lyricFormat: DEFAULT_LYRIC_FORMAT_OPTIONS,
  syllableMarker: DEFAULT_SYLLABLE_MARKER,
  uvrModelsPath: '', ensembleModels: [], backingModel: '', notifications: 'all', updateMode: 'notify',
};
const modelId = /^(?!\.{1,2}$)[\w.-]{1,160}$/;
const isModelId = value => typeof value === 'string' && modelId.test(value);

function text(input, field, max = 500) {
  if (typeof input !== 'string' || input.length > max) throw new Error('Invalid ' + field + '.');
  return input;
}
async function localFile(value, extensions) {
  const supplied = text(value, 'file path', 8192);
  if (!path.isAbsolute(supplied)) throw new Error('An absolute local file path is required.');
  const file = path.resolve(supplied), info = await fs.stat(file);
  if (!info.isFile() || info.size === 0) throw new Error('The selected file is empty or unavailable.');
  if (extensions && !extensions.has(path.extname(file).toLowerCase())) throw new Error('The selected file type is not supported.');
  return file;
}

async function readCdg(value) {
  const file = await localFile(value, new Set(['.cdg']));
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (!size || size > cdgByteLimit || size % cdgPacketBytes !== 0) {
      throw new Error('Choose a CD+G file with complete 24-byte packets and no more than one hour of graphics.');
    }
    // Read at most the checked size plus one byte, even if the file changes.
    const data = Buffer.alloc(size + 1);
    let length = 0;
    while (length < data.length) {
      const { bytesRead } = await handle.read(data, length, data.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== size) throw new Error('The CD+G file changed while it was open. Try again.');
    const bytes = new Uint8Array(data.buffer, data.byteOffset, size);
    new CdgPlayer(bytes);
    return bytes;
  } finally { await handle.close(); }
}
function loadSettings(file) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    const separatorAdapter = Object.hasOwn(separationDefaults, value.separatorAdapter) ? value.separatorAdapter : defaultSettings.separatorAdapter;
    const alignmentEngine = isAlignmentEngine(value.alignmentEngine) ? value.alignmentEngine : defaultSettings.alignmentEngine;
    return {
      ...Object.fromEntries(Object.keys(normalizeVideoExportOptions()).map(key => {
        try { return [key, normalizeVideoExportOptions({ [key]: value[key] })[key]]; }
        catch { return [key, defaultSettings[key]]; }
      })),
      ffmpegPath: typeof value.ffmpegPath === 'string' ? value.ffmpegPath : defaultSettings.ffmpegPath,
      separatorAdapter,
      separatorExecutable: typeof value.separatorExecutable === 'string' ? value.separatorExecutable : separationDefaults[separatorAdapter].executable,
      separatorModel: isModelId(value.separatorModel) && (!cloudAdapter(separatorAdapter) || separatorModels[separatorAdapter].some(model => model.id === value.separatorModel))
        ? value.separatorModel : separationDefaults[separatorAdapter].model,
      lyricAlignerExecutable: typeof value.lyricAlignerExecutable === 'string' ? value.lyricAlignerExecutable : defaultSettings.lyricAlignerExecutable,
      alignmentEngine, alignmentLanguage: alignmentLanguageFor(alignmentEngine, value.alignmentLanguage) || defaultSettings.alignmentLanguage,
      lyricFormat: normalizeLyricFormatOptions(value.lyricFormat),
      syllableMarker: isSyllableMarker(value.syllableMarker) ? value.syllableMarker : defaultSettings.syllableMarker,
      uvrModelsPath: typeof value.uvrModelsPath === 'string' && path.isAbsolute(value.uvrModelsPath) ? value.uvrModelsPath : '',
      ensembleModels: Array.isArray(value.ensembleModels) ? [...new Set(value.ensembleModels.filter(isModelId))].slice(0, 3) : [],
      backingModel: isModelId(value.backingModel) ? value.backingModel : '',
      notifications: ['off', 'errors', 'all'].includes(value.notifications) ? value.notifications : defaultSettings.notifications,
      updateMode: isStudioUpdateMode(value.updateMode) ? value.updateMode : defaultSettings.updateMode,
    };
  } catch { return { ...defaultSettings }; }
}
function validateSettings(value) {
  const separatorAdapter = value?.separatorAdapter ?? defaultSettings.separatorAdapter;
  if (!Object.hasOwn(separationDefaults, separatorAdapter)) throw new Error('Choose a supported stem separator.');
  const alignmentEngine = value?.alignmentEngine ?? defaultSettings.alignmentEngine;
  if (!isAlignmentEngine(alignmentEngine)) throw new Error('Choose a supported AI Sync engine.');
  const result = {
    ...normalizeVideoExportOptions(value),
    ffmpegPath: text(value?.ffmpegPath, 'FFmpeg executable', 4096).trim() || 'ffmpeg',
    separatorAdapter,
    separatorExecutable: text(value?.separatorExecutable, 'separator executable', 4096).trim() || separationDefaults[separatorAdapter].executable,
    separatorModel: text(value?.separatorModel, 'model name', 160).trim() || separationDefaults[separatorAdapter].model,
    lyricAlignerExecutable: text(value?.lyricAlignerExecutable, 'Python executable', 4096).trim() || defaultSettings.lyricAlignerExecutable,
    alignmentEngine, alignmentLanguage: text(value?.alignmentLanguage, 'alignment language', 16).trim() || 'en',
    lyricFormat: validateLyricFormatOptions(value?.lyricFormat),
    syllableMarker: validateSyllableMarker(value?.syllableMarker === undefined ? defaultSettings.syllableMarker : value.syllableMarker),
    uvrModelsPath: text(value?.uvrModelsPath ?? '', 'UVR models folder', 4096).trim(),
    ensembleModels: value?.ensembleModels ?? [],
    backingModel: text(value?.backingModel ?? '', 'backing-vocal model', 160).trim(),
    notifications: value?.notifications ?? defaultSettings.notifications,
    updateMode: value?.updateMode ?? defaultSettings.updateMode,
  };
  if (!['off', 'errors', 'all'].includes(result.notifications)) throw new Error('Choose off, errors or all for notifications.');
  if (!isStudioUpdateMode(result.updateMode)) throw new Error('Choose a supported update preference.');
  if (!isModelId(result.separatorModel)) throw new Error('Model names may contain letters, digits, dots, underscores, and hyphens.');
  if (cloudAdapter(separatorAdapter) && !separatorModels[separatorAdapter].some(model => model.id === result.separatorModel)) throw new Error('Choose an available model for this service.');
  if (result.uvrModelsPath && !path.isAbsolute(result.uvrModelsPath)) throw new Error('Choose an absolute UVR model folder.');
  if (!Array.isArray(result.ensembleModels) || result.ensembleModels.length > 3 || !result.ensembleModels.every(isModelId)
    || (result.backingModel && !isModelId(result.backingModel))) throw new Error('Choose valid models for the ensemble and backing-vocal pass.');
  result.ensembleModels = [...new Set(result.ensembleModels)];
  result.alignmentLanguage = alignmentLanguageFor(alignmentEngine, result.alignmentLanguage);
  if (!result.alignmentLanguage) throw new Error('Choose a language supported by ' + alignmentEngines[alignmentEngine].label + '.');
  return result;
}

function saveSettings(file, value) {
  const result = validateSettings(value);
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, JSON.stringify(result, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temporary, file);
  } finally { rmSync(temporary, { force: true }); }
  return result;
}

function runTool(executable, args, label, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: options.cwd, env: options.env, windowsHide: true, stdio: ['ignore', options.onStdout ? 'pipe' : 'ignore', 'pipe'] });
    if (options.onStdout) child.stdout.setEncoding('utf8').on('data', options.onStdout);
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr = (stderr + chunk).slice(-12000);
      options.onStderr?.(chunk);
    });
    child.once('error', error => reject(new Error('Could not start ' + label + ' (' + error.message + '). Check its executable in Preferences.')));
    child.once('close', (code, signal) => resolve({ code, signal, stderr }));
  });
}

// FFmpeg's machine-readable pipe is independent of localized diagnostics.
function renderProgress(duration, progress, phase) {
  let pending = '';
  return chunk => {
    const lines = (pending + chunk).split(/\r?\n/);
    pending = lines.pop().slice(-100);
    for (const line of lines) {
      const match = /^out_time_us=(\d+)$/.exec(line);
      if (match) progress?.(phase, Number(match[1]) / (duration * 1e6));
    }
  };
}

async function spawnTool(executable, args, label, options) {
  const result = await runTool(executable, args, label, options);
  if (result.code !== 0) throw new Error(label + ' failed (' + (result.signal || result.code) + '): ' + result.stderr.slice(-2400));
}

async function createGifPreview(file, destination, ffmpegPath) {
  const ffmpeg = text(ffmpegPath, 'FFmpeg executable', 4096).trim() || 'ffmpeg';
  await writeOutput(destination, true, target => spawnTool(ffmpeg, [
    '-v', 'error', '-nostdin', '-y', '-ignore_loop', '1', '-i', file, '-map', '0:v:0', '-an',
    '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2,setsar=1', '-fps_mode', 'vfr', '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', target,
  ], 'Animated backdrop preview'));
}

async function probeAudio(file, ffmpegPath = defaultSettings.ffmpegPath) {
  const source = await localFile(file, AUDIO_EXTENSIONS);
  const { code, stderr } = await runTool(ffmpegPath, [
    '-hide_banner', '-nostdin', '-i', source, '-map', '0:a:0', '-c:a', 'copy', '-t', '0', '-f', 'null', '-',
  ], 'FFmpeg');
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (code !== 0 || !duration) throw new Error('Could not read the audio duration for ' + path.basename(file) + '. Check FFmpeg or provide --duration.');
  const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
  if (seconds <= 0) throw new Error('The audio has no readable duration. Provide --duration.');
  return seconds;
}

async function removeExportScratch(directory) {
  try {
    // Sync clients and other Windows processes can briefly hold the scratch directory open.
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (error) {
    // Cleanup must preserve the published result or the error that prevented publication.
    console.warn('Could not remove a KaraStudio export temporary directory (' + (error.code || 'unknown error') + ').');
  }
}

// Finish writing next to the destination before publishing the result.
async function writeOutput(destination, overwrite, write) {
  const temporaryDirectory = await fs.mkdtemp(path.join(path.dirname(destination), '.tpv-export-'));
  const temporaryFile = path.join(temporaryDirectory, path.basename(destination));
  try {
    await write(temporaryFile);
    if (overwrite) await fs.rename(temporaryFile, destination);
    else {
      try {
        await fs.link(temporaryFile, destination);
      } catch (error) {
        if (!['ENOTSUP', 'EPERM', 'EOPNOTSUPP'].includes(error.code)) throw error;
        await fs.copyFile(temporaryFile, destination, constants.COPYFILE_EXCL);
      }
    }
    return destination;
  } finally { await removeExportScratch(temporaryDirectory); }
}

function exportBackground(value, fallback) {
  const color = normalizeHexColor(value, true);
  return color ? '0x' + hexColorOverBlack(color).slice(1) : fallback;
}

async function stageLyricFonts(directory, customFontPath, customDirectory = 'fonts') {
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'lyric-fonts'),
    path.join(__dirname, 'lyric-fonts'),
    path.join(__dirname, '..', 'public', 'lyric-fonts'),
    path.join(__dirname, '..', '..', 'public', 'lyric-fonts'),
  ].filter(Boolean);
  for (const source of candidates) {
    if (!(await fs.stat(source).catch(() => null))?.isDirectory()) continue;
    const fonts = path.join(directory, 'fonts');
    await fs.cp(source, fonts, { recursive: true });
    if (!customFontPath) return;
    const { bytes, family, exportName, videoSizeScale } = await fontFile(customFontPath);
    const customFonts = path.join(directory, customDirectory);
    await fs.mkdir(customFonts, { recursive: true });
    await fs.writeFile(path.join(customFonts, path.basename(portableLyricFontPath(customFontPath))), bytes);
    return { path: customFontPath, family, exportName, videoSizeScale };
  }
  throw new Error('KaraStudio’s lyric fonts could not be found. Reinstall the app and try again.');
}

async function rasterizeCdg(ass, duration, ffmpeg, customFontPath, singers, progress) {
  const encoder = new CdgEncoder(duration, singers);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tpv-studio-cdg-'));
  try {
    await fs.writeFile(path.join(directory, 'lyrics.ass'), text(ass, 'subtitle data', 8 * 1024 * 1024), 'utf8');
    await stageLyricFonts(directory, customFontPath);
    const executable = /[\\/]/.test(ffmpeg) ? path.resolve(ffmpeg) : ffmpeg;
    // Render at twice the CD+G resolution and average back down for a more even
    // glyph mask. Keep the subtitle markers in RGB so changing hue preserves coverage.
    const raster = `color=c=black:s=${cdgWidth * 2}x${cdgHeight * 2}:r=${cdgExportFrameRate}:d=${duration},format=rgb24`;
    const subtitles = `subtitles=filename=lyrics.ass:fontsdir=fonts,scale=${cdgWidth}:${cdgHeight}:flags=area`;
    const child = spawn(executable, [
      '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', raster,
      '-vf', subtitles, '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', 'pipe:1',
    ], { cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '', startupError;
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-2400); });
    child.once('error', error => { startupError = error; });
    const completion = new Promise(resolve => child.once('close', resolve));
    const frame = Buffer.alloc(cdgRgbFrameBytes);
    let frames = 0;
    let length = 0;
    try {
      for await (const chunk of child.stdout) {
        let offset = 0;
        while (offset < chunk.length) {
          const count = Math.min(frame.length - length, chunk.length - offset);
          chunk.copy(frame, length, offset, offset + count);
          offset += count;
          length += count;
          if (length === frame.length) {
            encoder.pushFrame(frame);
            progress?.('Rendering graphics', ++frames / (duration * cdgExportFrameRate));
            length = 0;
          }
        }
      }
    } catch (error) {
      child.kill();
      await completion;
      throw error;
    }
    const code = await completion;
    if (startupError) throw new Error('Could not start FFmpeg for CD+G export. Check its executable in Preferences.');
    if (code !== 0 || length) throw new Error('FFmpeg could not render the CD+G lyrics. ' + stderr.trim());
    return encoder.finish();
  } finally { await removeExportScratch(directory); }
}

async function exportCdg(input, destination, overwrite = true, progress) {
  if (input.cdgPath) {
    progress?.('Copying graphics');
    const bytes = await readCdg(input.cdgPath);
    return writeOutput(destination, overwrite, file => fs.writeFile(file, bytes));
  }
  const singers = Array.isArray(input.singers) ? input.singers : undefined;
  const lyrics = Array.isArray(input.lyrics) ? input.lyrics : null;
  const style = normalizeLyricStyle(input.lyricStyle);
  const ass = lyrics ? toAss(text(input.title, 'song title', 300), text(input.artist, 'song artist', 300),
    input.duration, lyrics, 'cdg', style, undefined, singers) : input.ass;
  const ffmpeg = text(input.ffmpegPath, 'FFmpeg executable', 4096).trim() || 'ffmpeg';
  const bytes = await rasterizeCdg(ass, input.duration, ffmpeg, input.customFontPath, lyrics ? cdgLyricColors(lyrics, style, singers) : undefined, progress);
  return writeOutput(destination, overwrite, file => fs.writeFile(file, bytes));
}

const mixLimiter = 'alimiter=limit=0.95:latency=1';

async function addStemMix(stems, args, filters, firstInput) {
  const channels = [];
  for (const [index, stem] of stems.entries()) {
    args.push('-i', await localFile(stem.path, AUDIO_EXTENSIONS));
    const channel = '[a' + index + ']';
    const volume = Math.max(0, Math.min(2, Number(stem.volume) || 0));
    filters.push('[' + (index + firstInput) + ':a]volume=' + volume + channel);
    channels.push(channel);
  }
  return channels.join('') + 'amix=inputs=' + channels.length + ':normalize=0:duration=longest';
}

function cdgPairName(value) {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/gu, '').trim();
  let name = '', bytes = 0;
  for (const character of cleaned) {
    bytes += Buffer.byteLength(character);
    if (bytes > 240) break;
    name += character;
  }
  name = name.replace(/[. ]+$/, '') || 'Karaoke';
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu.test(name) ? '_' + name : name;
}

function cdgCountIn(input) {
  if (!input.videoPresentation?.openingAudio?.fourClicks || !input.lyrics?.length) return null;
  const first = layoutLyrics(input.lyrics, input.duration, input.lyricStyle).entries[0]?.words[0]?.startSeconds;
  if (first === undefined) return null;
  const beat = countInBeat(input.bpm);
  const packets = Math.max(0, Math.ceil((4 * beat - first) * cdgPacketsPerSecond - 1e-7));
  const delay = packets / cdgPacketsPerSecond;
  return { beat, packets, delay, start: Math.max(0, first + delay - 4 * beat) };
}

async function exportCdgPackage(input, destination, overwrite = false, progress) {
  if (!Array.isArray(input?.stems) || !input.stems.length || input.stems.length > 24) {
    throw new Error('Add at least one audio stem before exporting MP3+G.');
  }
  if (path.extname(destination).toLowerCase() !== '.zip') throw new Error('Choose a .zip file for the MP3+G package.');
  const duration = Number(input.duration);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 3600) throw new Error('The project duration is invalid.');
  if (!input.cdgPath && !input.lyrics?.length) throw new Error('Attach an original CD+G file or add timed lyric cues first.');
  const title = text(input.title, 'song title', 300), artist = text(input.artist, 'song artist', 300);
  const name = cdgPairName(text(input.baseName ?? [artist, title].filter(Boolean).join(' - '), 'MP3+G name', 603));
  const ffmpeg = text(input.ffmpegPath ?? defaultSettings.ffmpegPath, 'FFmpeg executable', 4096).trim() || 'ffmpeg';
  const args = ['-v', 'error', '-nostdin', '-y'];
  const filters = [];
  const mix = await addStemMix(input.stems, args, filters, 0);
  // Keep this pair on the song clock, independent of video assets. When the
  // count-in needs space, add the same lead to both streams in whole packets.
  const clicks = cdgCountIn(input);
  const total = duration + (clicks?.delay ?? 0);
  if (total > 3600) throw new Error('The song with its count-in exceeds the one-hour CD+G limit.');
  return writeOutput(destination, overwrite, async temporaryFile => {
    let combined = mix;
    if (clicks) {
      const countFile = path.join(path.dirname(temporaryFile), 'count-in.wav');
      await fs.writeFile(countFile, clickTrack(clicks.beat));
      args.push('-i', countFile);
      filters.push(mix + ',adelay=' + decimal(clicks.delay * 1000) + ':all=1[alignedSong]');
      filters.push('[' + input.stems.length + ':a:0]adelay=' + decimal(clicks.start * 1000) + ':all=1[countIn]');
      combined = '[alignedSong][countIn]amix=inputs=2:normalize=0:duration=longest';
    }
    filters.push(combined + ',apad=whole_dur=' + decimal(total) + ',' + mixLimiter + '[mix]');
    args.push('-filter_complex', filters.join(';'), '-map', '[mix]', '-t', decimal(total), '-c:a', 'libmp3lame',
      '-ar', '44100', '-ac', '2', '-b:a', '320k', '-metadata', 'title=' + title, '-metadata', 'artist=' + artist, ...mediaMetadata(input, 'mp3'), '-f', 'mp3');
    const graphics = path.join(path.dirname(temporaryFile), 'graphics.cdg');
    const audio = path.join(path.dirname(temporaryFile), 'mix.mp3');
    await exportCdg({ ...input, duration, ffmpegPath: ffmpeg }, graphics, false,
      (phase, fraction) => progress?.(phase, fraction * .75));
    progress?.('Encoding MP3', .75);
    if (clicks?.packets) {
      const original = await fs.readFile(graphics);
      await fs.writeFile(graphics, Buffer.concat([Buffer.alloc(clicks.packets * cdgPacketBytes), original]));
    }
    await spawnTool(ffmpeg, [...args, '-progress', 'pipe:1', '-nostats', audio], 'FFmpeg MP3 export', {
      onStdout: renderProgress(total, (phase, fraction) => progress?.(phase, .75 + .23 * fraction), 'Encoding MP3'),
    });
    progress?.('Packaging MP3+G', .98);
    const zip = new yazl.ZipFile();
    zip.on('error', error => zip.outputStream.destroy(error));
    zip.addFile(graphics, name + '.cdg');
    zip.addFile(audio, name + '.mp3', { compress: false });
    zip.end();
    await pipeline(zip.outputStream, createWriteStream(temporaryFile));
  });
}

async function exportKit(input, destination, overwrite = true, progress) {
  if (!input || !Array.isArray(input.stems) || input.stems.length > 24 || !input.lyrics || typeof input.lyrics !== 'object') throw new Error('Invalid TPV kit project.');
  const manifest = text(input.manifest, 'kit manifest', 2 * 1024 * 1024);
  const stems = [];
  for (const stem of input.stems) stems.push({ path: await localFile(stem.path, AUDIO_EXTENSIONS), name: text(stem.name, 'stem name', 300) });
  const cdg = input.cdgPath ? await localFile(input.cdgPath, new Set(['.cdg'])) : null;
  const background = input.backgroundPath ? await localFile(input.backgroundPath, BACKGROUND_EXTENSIONS) : null;
  const presentation = normalizeVideoPresentation(input.videoPresentation);
  const presentationFiles = [];
  if (presentation.openingAudio.path) {
    const source = await localFile(presentation.openingAudio.path, AUDIO_EXTENSIONS);
    presentationFiles.push({ path: source, entry: portableVideoPath('openingAudio', source) });
  }
  for (const kind of ['logo', 'openingAnimation', 'closingAnimation']) {
    const source = presentation[kind].path;
    if (source) presentationFiles.push({ path: await localFile(source, kind === 'logo' ? LOGO_EXTENSIONS : ANIMATION_EXTENSIONS), entry: portableVideoPath(kind, source) });
  }
  const card = presentation.titleCard;
  if (card.backgroundSource === 'custom' && card.backgroundPath) {
    const source = await localFile(card.backgroundPath, new Set(TITLE_BACKGROUND_EXTENSIONS));
    presentationFiles.push({ path: source, entry: portableVideoPath('titleBackground', source) });
  }
  if (card.footerFont === 'custom' && card.footerCustomFont) {
    const footer = await describeLyricFont(card.footerCustomFont.path);
    presentationFiles.push({ path: footer.path, entry: portableVideoPath('titleFooterFont', footer.path) });
  }
  const font = input.customFontPath ? await describeLyricFont(input.customFontPath) : null;
  const lyricEntries = Object.entries(input.lyrics);
  if (lyricEntries.some(([name]) => !['lyrics.json', 'lyrics.enhanced.lrc', 'lyrics.srt'].includes(name))) throw new Error('Unexpected kit lyrics file.');
  return writeOutput(destination, overwrite, async temporaryFile => {
    const zip = new yazl.ZipFile();
    zip.on('error', error => zip.outputStream.destroy(error));
    zip.addBuffer(Buffer.from(manifest), 'manifest.json');
    for (const [name, contents] of lyricEntries) zip.addBuffer(Buffer.from(text(contents, 'kit lyrics', 4 * 1024 * 1024)), 'lyrics/' + name);
    const files = stems.map((stem, index) => {
      const filename = path.basename(stem.path).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 140) || 'stem.wav';
      return { path: stem.path, entry: 'stems/' + String(index + 1).padStart(2, '0') + '-' + filename };
    });
    if (cdg) files.push({ path: cdg, entry: 'source/' + path.basename(cdg).replace(/[^\p{L}\p{N}._ -]/gu, '_') });
    if (background) files.push({ path: background, entry: portableBackgroundPath(background) });
    files.push(...presentationFiles);
    if (font) files.push({ path: font.path, entry: portableLyricFontPath(font.path) });
    const stats = await Promise.all(files.map(asset => fs.stat(asset.path)));
    const totalBytes = stats.reduce((sum, stat) => sum + stat.size, 0);
    let packed = 0;
    progress?.('Packing media', 0);
    files.forEach((asset, index) => {
      const { size, mtime, mode } = stats[index];
      zip.addReadStreamLazy(asset.entry, { size, mtime, mode }, ready => {
        const source = createReadStream(asset.path);
        source.on('error', error => zip.outputStream.destroy(error));
        source.on('data', chunk => progress?.('Packing media', (packed += chunk.length) / totalBytes));
        ready(null, source);
      });
    });
    zip.end();
    await pipeline(zip.outputStream, createWriteStream(temporaryFile));
  });
}

async function exportVideo(input, destination, overwrite = true, progress) {
  if (!input || !Array.isArray(input.stems) || !input.stems.length || input.stems.length > 24) throw new Error('Add at least one audio stem before exporting a video.');
  const duration = Number(input.duration);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 3600) throw new Error('The project duration is invalid.');
  const ffmpeg = text(input.ffmpegPath, 'FFmpeg executable', 4096).trim() || 'ffmpeg';
  const executable = /[\\/]/.test(ffmpeg) ? path.resolve(ffmpeg) : ffmpeg;
  const title = text(input.title, 'song title', 300), artist = text(input.artist, 'song artist', 300);
  const { resolution, quality, lyricOffsetMs } = normalizeVideoExportOptions(input);
  const frame = videoResolutions[resolution];
  const { crf, preset } = videoQualities[quality];
  const lyrics = Array.isArray(input.lyrics) ? offsetExportLyrics(input.lyrics, lyricOffsetMs) : undefined;
  if (lyricOffsetMs && (input.cdgPath || !lyrics)) throw new Error('A lyric offset needs editable lyrics.');
  const style = normalizeLyricStyle(input.lyricStyle);
  const customFontPath = (style.font === 'custom' ? style.customFont.path : undefined) ?? input.customFontPath;
  const presentationExtensions = { openingAudio: AUDIO_EXTENSIONS, logo: LOGO_EXTENSIONS, titleBackground: new Set(TITLE_BACKGROUND_EXTENSIONS),
    openingAnimation: ANIMATION_EXTENSIONS, closingAnimation: ANIMATION_EXTENSIONS };
  const { presentation, timeline } = await readVideoPresentation({ ...input, lyrics }, duration,
    (kind, source) => localFile(source, presentationExtensions[kind]),
    source => probeVideoAnimation(source, executable));
  const sources = [input.backgroundPath, input.cdgPath, customFontPath, ...input.stems.map(stem => stem.path),
    ...videoPresentationAssets(presentation)].filter(Boolean);
  const target = await fs.realpath(destination).catch(() => path.resolve(destination));
  const compatible = candidate => process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  for (const source of sources) {
    const physical = await fs.realpath(source).catch(() => path.resolve(source));
    if (compatible(physical) === compatible(target)) throw new Error('Choose a video output different from the source media.');
  }
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tpv-studio-'));
  const assPath = path.join(tempDir, 'lyrics.ass');
  try {
    const logo = presentation.logo;
    if (logo.path && path.extname(logo.path).toLowerCase() === '.svg') {
      logo.path = await rasterizeSvgLogo(logo.path, path.join(tempDir, 'logo.png'));
    }
    progress?.('Checking video assets');
    logo.path = await prepareExportImage(logo.path, 'overlay logo', tempDir, executable, runTool);
    const args = ['-y', '-nostdin', '-progress', 'pipe:1', '-nostats'];
    const color = exportBackground(input.backgroundColor ?? style.backgroundColor, '0x171226');
    const hasTitles = Boolean(timeline.openingTitle || timeline.closingTitle);
    const useBackdrop = !input.cdgPath || hasTitles && presentation.titleCard.backgroundSource === 'song';
    const source = useBackdrop && input.backgroundPath ? await localFile(input.backgroundPath, BACKGROUND_EXTENSIONS) : null;
    const backdrop = { source: await prepareExportImage(source, 'backdrop', tempDir, executable, runTool), color, loop: input.backgroundLoop !== false };
    if (hasTitles && presentation.titleCard.backgroundSource === 'custom') {
      presentation.titleCard.backgroundPath = await prepareExportImage(presentation.titleCard.backgroundPath, 'title background', tempDir, executable, runTool);
    }
    if (hasTitles || timeline.openingAnimation || timeline.closingAnimation || presentation.logo.path) args.push('-filter_complex_threads', '1');
    // A similarly named bundled face should not compete with the selected project file.
    const lyricFontDirectory = style.font === 'custom' ? 'project-font' : 'fonts';
    const titleFont = presentation.titleCard.font;
    const titleFonts = titleFont === 'lyrics' ? lyricFontDirectory : 'fonts';
    const font = hasTitles || !input.cdgPath ? await stageLyricFonts(tempDir, customFontPath, lyricFontDirectory) : undefined;
    // Resolve names from the staged face. Older projects can contain an export name that libass won't match.
    const renderedStyle = style.font === 'custom' && font ? { ...style, customFont: font } : style;
    const fontSizeScale = style.font === 'custom' ? font?.videoSizeScale : lyricFonts[style.font].videoSizeScale;
    let footerFonts;
    if (hasTitles) {
      const titleSizeScale = titleFont === 'lyrics' ? fontSizeScale : lyricFonts[titleFont].videoSizeScale;
      // Both scenes read the same ASS track from zero and trim it to their
      // own length. Cover the longer Auto card, including its footer.
      const card = { ...presentation.titleCard, duration: timeline.duration };
      const ass = toTitleAss(title, artist, card, renderedStyle, titleSizeScale, input);
      await fs.writeFile(path.join(tempDir, 'title.ass'), ass, 'utf8');
      if (card.footer.trim()) {
        const footerFont = card.footerFont;
        footerFonts = footerFont === 'custom' ? 'footer-font' : footerFont === 'lyrics' ? lyricFontDirectory : 'fonts';
        const customFooter = footerFont === 'custom' ? await stageLyricFonts(tempDir, card.footerCustomFont.path, footerFonts) : undefined;
        const footerSizeScale = footerFont === 'lyrics' ? fontSizeScale
          : footerFont === 'custom' ? customFooter?.videoSizeScale : lyricFonts[footerFont].videoSizeScale;
        const footer = toTitleFooterAss(customFooter ? { ...card, footerCustomFont: customFooter } : card, renderedStyle, footerSizeScale);
        await fs.writeFile(path.join(tempDir, 'footer.ass'), footer, 'utf8');
      }
    }
    let base;
    if (input.cdgPath) {
      const graphics = path.join(tempDir, 'lyrics.cdg');
      const bytes = await readCdg(input.cdgPath);
      if ((bytes[0] & 63) !== 9) {
        // FFmpeg emits frames only for graphics packets. Start with an unchanged
        // frame when the original stream opens with an empty or non-CDG packet.
        bytes.fill(0, 0, cdgPacketBytes);
        bytes[0] = 9;
      }
      await fs.writeFile(graphics, bytes);
      args.push('-protocol_whitelist', 'file,pipe', '-f', 'cdg', '-i', graphics);
      const graphicWidth = Math.round(frame.height * cdgWidth / cdgHeight);
      const margin = Math.floor((frame.width - graphicWidth) / 2);
      base = `fps=30:start_time=0,format=yuv420p,scale=${graphicWidth}:${frame.height}:flags=neighbor,pad=${frame.width}:${frame.height}:${margin}:0,setsar=1,tpad=stop_mode=clone:stop_duration=${duration}`;
    } else {
      const ass = lyrics ? toAss(title, artist, duration, lyrics, 'video', renderedStyle, {
        offset: timeline.audioStart, openingCountdown: videoCountdownBar(timeline, renderedStyle), fontSizeScale,
      }, Array.isArray(input.singers) ? input.singers : undefined) : input.ass;
      await fs.writeFile(assPath, text(ass, 'subtitle data', 8 * 1024 * 1024), 'utf8');
      base = backdropInput(args, frame, { ...backdrop, length: duration });
    }
    const afterSong = Math.max(0, timeline.duration - timeline.audioEnd);
    const pauseFrames = timeline.audioStart || afterSong
      ? 'tpad=start_mode=' + (input.cdgPath ? 'add' : 'clone') + ':start_duration=' + decimal(timeline.audioStart)
        + ':stop_mode=add:stop_duration=' + decimal(afterSong) + ':color=' + color + ','
      : '';
    const filters = ['[0:v]' + base + ',trim=duration=' + duration + ',setpts=PTS-STARTPTS,' + pauseFrames
      + (input.cdgPath ? 'null' : 'subtitles=filename=lyrics.ass:fontsdir=' + lyricFontDirectory) + '[songVideo]'];
    const stemMix = await addStemMix(input.stems, args, filters, 1);
    if (timeline.clicks) await fs.writeFile(path.join(tempDir, 'count-in.wav'), clickTrack(timeline.clicks.beat));
    const render = appendVideoPresentation({ args, filters, presentation, timeline, titleFonts, footerFonts, backdrop, frame, firstInput: input.stems.length + 1 });
    const songDelay = Math.round(timeline.audioStart * 1000);
    filters.push(stemMix + (songDelay ? ',adelay=' + songDelay + ':all=1' : '') + ',apad=whole_dur=' + decimal(timeline.duration) + '[songAudio]');
    filters.push('[songAudio]' + render.audio.map(label => '[' + label + ']').join('') + 'amix=inputs=' + (render.audio.length + 1) + ':normalize=0:duration=longest,' + mixLimiter + '[mix]');
    const mp4Tags = mediaMetadata(input, 'mp4');
    // The fast AAC coder avoids FFmpeg 9.1 stalls where opening silence meets audio.
    args.push('-filter_complex', filters.join(';'), '-map', '[' + render.video + ']', '-map', '[mix]', '-t', decimal(timeline.duration),
      '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k',
      '-movflags', mp4Tags.length ? '+faststart+use_metadata_tags' : '+faststart', '-metadata', 'title=' + title,
      '-metadata', 'artist=' + artist, ...mp4Tags, '-f', 'mp4');
    progress?.('Rendering video', 0);
    return await writeOutput(destination, overwrite, temporaryFile => spawnTool(executable, [...args, temporaryFile], 'FFmpeg',
      { cwd: tempDir, onStdout: renderProgress(timeline.duration, progress, 'Rendering video') }));
  } finally { await removeExportScratch(tempDir); }
}

async function probeVideoAnimation(source, executable) {
  const { code, stderr } = await runTool(executable, [
    '-hide_banner', '-nostdin', '-i', source, '-map', '0:v:0', '-c:v', 'copy', '-t', '0', '-f', 'null', '-',
  ], 'FFmpeg');
  const stamp = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (code !== 0 || !stamp) throw new Error('Could not read the opening or closing animation ' + path.basename(source) + '.');
  const duration = Number(stamp[1]) * 3600 + Number(stamp[2]) * 60 + Number(stamp[3]);
  if (duration <= 0 || duration > 300) throw new Error('Choose a readable animation up to five minutes long.');
  return { duration, hasAudio: /Stream #[^\r\n]*\bAudio:/.test(stderr) };
}

async function separate(input, directory, onProgress) {
  const source = await localFile(input?.sourcePath, AUDIO_EXTENSIONS);
  const adapter = input.adapter ?? defaultSettings.separatorAdapter;
  if (adapter !== 'audio-separator' && adapter !== 'demucs') throw new Error('Choose Audio Separator or Demucs for local separation.');
  const executable = await resolveSeparatorExecutable(adapter, text(input.executable ?? separationDefaults[adapter].executable, 'separator executable', 4096).trim());
  const model = text(input.model ?? separationDefaults[adapter].model, 'model name', 160).trim();
  if (!executable || model === '.' || model === '..' || !/^[\w.-]+$/.test(model)) throw new Error('Configure a valid executable and model name in Preferences.');
  const modelArgs = localSeparatorArgs(adapter, input.modelOptions);
  const { extra, backing } = normalizeEnsemble(model, input.ensembleModels, input.backingModel);
  if (adapter === 'demucs' && (extra.length || backing)) throw new Error('Choose Audio Separator to use an ensemble or vocal splitter.');
  const outputDirectory = await fs.mkdtemp(path.join(directory, 'tpv-separated-'));
  const run = (file, args, label, message = 'Separating stems…') => {
    onProgress?.({ message });
    return spawnTool(file, args, label, onProgress ? { onStderr: stemToolProgress(onProgress, message) } : undefined);
  };
  try {
    if (adapter === 'audio-separator') {
      return await runAudioSeparator({ source, executable, model, modelDirectory: input.modelDirectory, modelArgs, extra, backing, extensions: AUDIO_EXTENSIONS },
        outputDirectory, run);
    }
    const repo = input.modelDirectory ? ['--repo', input.modelDirectory] : [];
    const demucsArgs = ['--name', model, '--out', outputDirectory, ...modelArgs, source];
    try {
      await run(executable, [...repo, ...demucsArgs], 'Demucs');
    } catch (error) {
      if (!repo.length || !/Weights only load failed|WeightsUnpickler error/.test(error.message)) throw error;
      // Newer PyTorch can reject Demucs's local checkpoint loader. The built-in catalog verifies model downloads.
      await run(executable, demucsArgs, 'Demucs', 'Loading the model through the Demucs catalog…');
    }
    const stemDirectory = path.join(outputDirectory, model, path.parse(source).name);
    const entries = await fs.readdir(stemDirectory, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const files = entries.filter(item => item.isFile() && AUDIO_EXTENSIONS.has(path.extname(item.name).toLowerCase()))
      .map(item => path.join(stemDirectory, item.name)).sort();
    if (!files.length) throw new Error('Separation completed but produced no supported audio files.');
    return { files, outputDirectory };
  } catch (cause) {
    // Keep older takes and remove only the uncommitted directory for this attempt.
    await removeExportScratch(outputDirectory);
    throw cause;
  }
}

async function prepareAlignmentInput(input, engine) {
  if (!isAlignmentEngine(engine)) throw new Error('Choose a supported AI Sync engine.');
  const language = alignmentLanguageFor(engine, text(input?.language, 'alignment language', 16));
  const lyrics = input?.lyrics;
  if (!language) throw new Error('Choose a language supported by ' + alignmentEngines[engine].label + '.');
  if (!Array.isArray(lyrics) || !lyrics.length || lyrics.length > 500 || lyrics.some(line => typeof line !== 'string' || !line.trim() || line.length > 2000) || Buffer.byteLength(JSON.stringify(lyrics)) > 256 * 1024) throw new Error('Provide up to 500 nonempty lyric lines (maximum 256 KB total).');
  const range = input?.range;
  if (range !== undefined) {
    if (!range || typeof range !== 'object' || Array.isArray(range) || !Number.isFinite(range.startSeconds) || !Number.isFinite(range.endSeconds)
      || range.startSeconds < 0 || range.endSeconds <= range.startSeconds || range.endSeconds > 3600) {
      throw new Error('Choose an audio start and end in order, within the first hour of the track.');
    }
    const length = Math.round((range.endSeconds - range.startSeconds) * 1_000_000) / 1_000_000;
    if (length < 0.1) throw new Error('Choose an audio section at least 0.1 seconds long.');
    if (engine === 'qwen' && length > 300) {
      throw new Error('Qwen3 supports up to five minutes of audio. Choose a shorter section.');
    }
    if (engine === 'singing-ctc' && length > 600) {
      throw new Error('Singing Aligner supports up to ten minutes of audio. Choose a shorter section.');
    }
  }
  return { engine, language, lyrics, audioPath: await localFile(input?.audioPath, AUDIO_EXTENSIONS),
    ...(range ? { range: { startSeconds: range.startSeconds, endSeconds: range.endSeconds } } : {}) };
}

async function runAlignmentRange({ range, ...request }, ffmpegPath, align) {
  if (!range) return align(request);
  const duration = await probeAudio(request.audioPath, ffmpegPath);
  const { startSeconds, endSeconds } = range;
  // FFmpeg reports source duration to centisecond precision.
  if (endSeconds > duration + 0.02 || startSeconds >= duration) {
    throw new Error('The audio section extends past the selected track. Choose an earlier end time.');
  }
  const length = endSeconds - startSeconds;
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'tpv-align-section-'));
  const audioPath = path.join(folder, mediaUploadName(request.audioPath, '.wav'));
  try {
    // Output-side seeking discards decoded samples before the requested start.
    await spawnTool(ffmpegPath, ['-v', 'error', '-nostdin', '-i', request.audioPath, '-ss', decimal(startSeconds),
      '-t', decimal(length), '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1',
      '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioPath], 'FFmpeg audio section preparation');
    const clipDuration = Math.min(length, await probeAudio(audioPath, ffmpegPath));
    const result = await align({ ...request, audioPath, duration: clipDuration });
    const words = result.words.map(word => {
      // Allow only the provider's small timestamp rounding error at the cut.
      const end = Math.min(clipDuration, word.end);
      if (!Number.isFinite(word.start) || !Number.isFinite(word.end) || word.start < 0
        || end <= word.start || word.end > clipDuration + 0.08) {
        throw new Error('The aligner returned timings outside the selected audio section. Existing lyric timing was kept.');
      }
      return { ...word, start: startSeconds + word.start, end: startSeconds + end };
    });
    return { ...result, duration, words };
  } finally { await removeExportScratch(folder); }
}

async function runCloudAlignment(request, key, ffmpegPath = defaultSettings.ffmpegPath, options) {
  const align = async audioPath => {
    const result = await alignCloudLyrics({ ...request, audioPath }, key, options);
    return { ...result, words: matchProviderWords(request.lyrics, result.words) };
  };
  if (request.engine !== 'vultr') return align(request.audioPath);
  const extension = path.extname(request.audioPath).toLowerCase();
  const { size } = await fs.stat(request.audioPath);
  if ((extension === '.mp3' || extension === '.wav') && size <= vultrMaximumBytes) {
    return align(request.audioPath);
  }
  // Compress a private copy for large WAV files and formats that Vultr cannot ingest directly.
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'tpv-vultr-'));
  try {
    const audioPath = path.join(folder, mediaUploadName(request.audioPath, '.mp3'));
    await spawnTool(ffmpegPath, ['-v', 'error', '-nostdin', '-i', request.audioPath,
      '-map', '0:a:0', '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '96k', audioPath], 'FFmpeg audio preparation for Vultr');
    return await align(audioPath);
  } finally { await removeExportScratch(folder); }
}

function localAlignmentDiagnostics(reportProgress) {
  const maximumDetail = 2400;
  const prefix = 'Lyric alignment failed:';
  let partialLine = '', tail = '', preferred;

  function record(raw) {
    const line = stripVTControlCharacters(raw).trim();
    if (line.startsWith('Studio alignment progress: ')) {
      try {
        const { message, progress } = JSON.parse(line.slice('Studio alignment progress: '.length));
        if (typeof message === 'string' && message.trim()) reportProgress?.({
          phase: 'aligning', message: message.replace(/[\r\n]+/g, ' ').trim().slice(0, 180),
          ...(Number.isFinite(progress) && progress >= 0 && progress <= 1 ? { progress } : {}),
        });
      } catch { /* An incomplete progress announcement should not stop lyric sync. */ }
      return;
    }
    // Preserve the start of a Python diagnostic when later stderr exceeds the display limit.
    if (line.startsWith(prefix)) {
      preferred = { summary: true, message: line.slice(prefix.length).trim().slice(0, maximumDetail) };
      return;
    }
    if (!line || line.includes('You are sending unauthenticated requests to the HF Hub') || /^\*{3,}$/.test(line)
      || /\b\d{1,3}%\s*\|/.test(line)
      || /\[\d+:\d\d(?:<[^,]+)?,\s*[^,\]]+(?:\/s|s\/it)\]$/.test(line)) return;
    if (line.startsWith('LookupError:') && !preferred?.summary) {
      preferred = { summary: false, message: line.slice(0, maximumDetail) };
    } else if (preferred && preferred.message.length < maximumDetail) {
      preferred.message = (preferred.message ? preferred.message + '\n' + line : line).slice(0, maximumDetail);
    }
    tail = (tail ? tail + '\n' + line : line).slice(-maximumDetail);
  }

  return {
    collect(chunk) {
      const lines = (partialLine + chunk).split(/[\r\n]+/);
      partialLine = lines.pop().slice(0, 12000);
      for (const line of lines) record(line);
    },
    failure({ code, signal }, label) {
      if (signal === 'SIGINT' || signal === 'SIGTERM' || code === 130 || code === 0xc000013a || code === -1073741510) {
        return new Error('Lyric synchronization canceled.');
      }
      record(partialLine);
      const details = preferred?.message || tail;
      if (preferred?.summary && preferred.message) return new Error(preferred.message);
      return new Error(label + ' failed (' + (signal || code) + ')' + (details ? ': ' + details : '.'));
    },
  };
}

async function alignLyrics(input, scriptPath, prepareExecutable, engine = 'whisperx', reportProgress) {
  if (isCloudAlignmentEngine(engine)) throw new Error('Choose a local AI Sync engine.');
  const { audioPath, language, lyrics } = await prepareAlignmentInput(input, engine);
  const executable = text(prepareExecutable ? await prepareExecutable() : input?.executable, 'AI Sync runtime', 4096).trim();
  if (!executable) throw new Error('The AI Sync runtime is unavailable.');
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tpv-align-'));
  const inputPath = path.join(tempDir, 'lyrics.json'), outputPath = path.join(tempDir, 'aligned.json');
  try {
    await fs.writeFile(inputPath, JSON.stringify({ lyrics }), 'utf8');
    const label = alignmentEngines[engine].label + ' lyric alignment';
    const diagnostic = localAlignmentDiagnostics(reportProgress);
    const run = await runTool(executable, [scriptPath, '--engine', engine, '--audio', audioPath, '--input', inputPath, '--output', outputPath, '--language', language],
      label, { onStderr: diagnostic.collect, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    if (run.code !== 0) throw diagnostic.failure(run, label);
    const result = JSON.parse(await fs.readFile(outputPath, 'utf8'));
    if (!Number.isFinite(result.duration) || !Array.isArray(result.words) || result.words.length > 10000
      || (result.reviewLineIndexes !== undefined && (!Array.isArray(result.reviewLineIndexes)
        || result.reviewLineIndexes.length > lyrics.length
        || result.reviewLineIndexes.some(index => !Number.isSafeInteger(index) || index < 0 || index >= lyrics.length)))) {
      throw new Error('The alignment tool returned an invalid result.');
    }
    return result;
  } finally { await fs.rm(tempDir, { recursive: true, force: true }); }
}

module.exports = { cdgCountIn, AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, BACKGROUND_EXTENSIONS, ANIMATION_EXTENSIONS, LOGO_EXTENSIONS, cloudAdapter, defaultSettings, separationDefaults, text, localFile, readCdg, loadSettings, validateSettings, saveSettings, exportKit, exportVideo, exportCdg, exportCdgPackage, createGifPreview, separate, alignLyrics, prepareAlignmentInput, runAlignmentRange, runCloudAlignment, probeAudio, probeVideoAnimation, writeOutput };
