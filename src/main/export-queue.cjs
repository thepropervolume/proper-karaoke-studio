/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const fs = require('node:fs/promises');
const path = require('node:path');
const { checkFormats, exportFormats } = require('../domain/export-formats.ts');
const { toLrc, toLyricsJson, toSrt } = require('../domain/lyrics-formats.ts');
const { songMetadata } = require('../domain/song-metadata.ts');
const { toPortableKitProject } = require('../domain/project.ts');
const { normalizeVideoExportOptions, offsetExportLyrics } = require('../domain/video-export-options.ts');
const { normalizeVideoPresentation, videoPresentationAssets } = require('../domain/video-presentation.ts');
const { projectOutputBase } = require('./media-filename.cjs');
const { exportVideo, exportCdg, exportCdgPackage, exportKit, writeOutput, text } = require('./studio-operations.cjs');

function defaultExportName(project, format, batch = false) {
  return projectOutputBase(project) + '.' + (format === 'original-cdg' && !batch ? 'cdg' : exportFormats[format].suffix);
}

async function pathKey(value) {
  const file = await fs.realpath(value).catch(() => path.resolve(value));
  return process.platform === 'win32' ? file.toLowerCase() : file;
}

// Resolve all collisions before writing anything. A new file which appears
// after confirmation must never be replaced by a later job in the queue.
async function planOutputs(project, formats, options) {
  const { destination, directory, protectedFiles = [], overwrite, confirmReplace } = options;
  const inputs = [...protectedFiles, project.backgroundPath, project.importedCdg, project.lyricStyle?.customFont?.path,
    ...project.stems.map(stem => stem.path), ...videoPresentationAssets(normalizeVideoPresentation(project.videoPresentation))];
  const protectedPaths = new Set(await Promise.all(inputs.filter(Boolean).map(pathKey)));
  const jobs = [];
  for (const format of formats) {
    const file = destination ?? path.join(directory, defaultExportName(project, format, formats.length > 1));
    const key = await pathKey(file);
    if (protectedPaths.has(key)) throw new Error('Choose an output path different from project, settings, and source files.');
    protectedPaths.add(key);
    const existing = await fs.lstat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (existing && !existing.isFile()) throw new Error('Choose a regular output file for ' + path.basename(file) + '.');
    jobs.push({ format, file, replace: Boolean(existing) });
  }
  const collisions = jobs.filter(job => job.replace).map(job => job.file);
  if (collisions.length && !overwrite) {
    if (!confirmReplace) throw new Error('Output already exists. Pass --force to replace it. ' + collisions.map(file => path.basename(file)).join(', '));
    if (!await confirmReplace(collisions)) return null;
  }
  return jobs;
}

async function writeFormat({ format, file, replace }, project, options, ffmpegPath, progress) {
  const { title, artist, durationSeconds: duration, stems, lyricStyle, singers, backgroundPath, videoPresentation, importedCdg } = project;
  const customFontPath = lyricStyle?.font === 'custom' ? lyricStyle.customFont?.path : undefined;
  const media = { title, artist, ...songMetadata(project), duration, stems, lyricStyle, singers, customFontPath, ffmpegPath };
  if (format === 'mp4') {
    return exportVideo({ ...media, ...options, lyrics: project.lyrics, videoPresentation, backgroundPath,
      backgroundLoop: project.backgroundLoop, backgroundColor: lyricStyle?.backgroundColor,
      cdgPath: project.lyrics.length ? null : importedCdg }, file, replace, progress);
  }
  if (format === 'original-cdg') {
    if (!importedCdg) throw new Error('Attach an original CD+G file first.');
    return exportCdg({ cdgPath: importedCdg }, file, replace, progress);
  }
  // A kit is editable source. Preserve original coordinates in both its
  // manifest and its lyric companions, even when playback exports are shifted.
  const lyrics = format === 'tpvkit' ? project.lyrics : offsetExportLyrics(project.lyrics, options.lyricOffsetMs);
  if (format === 'cdg' || format === 'mp3g') {
    const original = !project.lyrics.length && importedCdg;
    if (!original && !lyrics.length) throw new Error('Attach an original CD+G file or add timed lyric cues first.');
    if (original && options.lyricOffsetMs) throw new Error('A lyric offset requires editable cues. The original CD+G is an exact copy.');
    const render = format === 'mp3g' ? exportCdgPackage : exportCdg;
    return render({ ...media, videoPresentation, lyrics, cdgPath: original || null,
      duration: duration || lyrics.reduce((end, line) => Math.max(end, line.endSeconds), 0) }, file, replace, progress);
  }
  const contents = {
    json: () => toLyricsJson(title, artist, duration, lyrics, singers, project),
    lrc: () => toLrc(title, artist, lyrics, project),
    srt: () => toSrt(lyrics),
  };
  if (format === 'tpvkit') {
    return exportKit({ manifest: JSON.stringify(toPortableKitProject(project), null, 2), stems, backgroundPath, videoPresentation,
      cdgPath: importedCdg, customFontPath,
      lyrics: { 'lyrics.json': contents.json(), 'lyrics.enhanced.lrc': contents.lrc(), 'lyrics.srt': contents.srt() } },
      file, replace, progress);
  }
  const content = text(contents[format](), 'file contents', 4 * 1024 * 1024);
  return writeOutput(file, replace, async target => {
    progress('Writing lyrics');
    await fs.writeFile(target, content, 'utf8');
  });
}

async function runExportQueue(options) {
  const { project, formats, ffmpegPath, onProgress } = options;
  checkFormats(formats);
  const videoOptions = normalizeVideoExportOptions({ ...project.videoExportOptions, ...options.videoOptions });
  const jobs = await planOutputs(project, formats, options);
  if (!jobs) return null;
  const outputs = {}, failures = [];
  for (const [index, { format, file }] of jobs.entries()) {
    let previous = '';
    const progress = (phase, fraction, state = 'running') => {
      const percent = Number.isFinite(fraction) ? Math.min(state === 'complete' ? 100 : 99, Math.max(0, Math.floor(fraction * 100))) : undefined;
      const key = phase + percent;
      if (previous === key) return;
      previous = key;
      onProgress?.({ format, index, total: jobs.length, phase, fraction: percent == null ? undefined : percent / 100, state });
    };
    progress('Preparing');
    try {
      await writeFormat(jobs[index], project, videoOptions, ffmpegPath, progress);
      outputs[format] = file;
      progress('Saved', 1, 'complete');
    } catch (error) {
      progress('Failed', undefined, 'failed');
      if (jobs.length === 1) throw error;
      failures.push(exportFormats[format].label + ' — ' + error.message);
    }
  }
  if (failures.length) {
    const saved = Object.keys(outputs).map(format => exportFormats[format].label);
    throw new Error((saved.length ? 'Saved ' + saved.join(', ') + '. ' : '') + 'Failed to export ' + failures.join('\n'));
  }
  return outputs;
}

module.exports = { defaultExportName, runExportQueue };
