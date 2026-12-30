import { songMetadata } from '../domain/song-metadata.ts';
import { lstat, mkdir, open, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chooseAlignmentStem, isIsolatedAlignmentStem } from '../domain/alignment-source.ts';
import { alignmentLinesToReview, applyForcedAlignment } from '../domain/forced-alignment.ts';
import { applyFlaggedAlignment } from '../domain/apply-flagged-alignment.ts';
import { newLyricLines } from '../domain/project.ts';
import { parseLyricsFile, toLrc, toLyricsJson, toSrt } from '../domain/lyrics-formats.ts';
import { formatLyricText, MAXIMUM_LYRIC_TEXT_BYTES, readTextForLyricFormat } from '../domain/lyric-format.ts';
import { loadProject, projectRevision, projectSchema, saveProject } from '../domain/project-file.mjs';
import alignmentMedia from '../main/alignment-media.cjs';
import operations from '../main/studio-operations.cjs';
import flaggedAlignment from '../main/flagged-alignment.cjs';
import { addProjectStems } from './project-commands.mjs';

export { formatLyricText };

async function readLyricText(file) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > MAXIMUM_LYRIC_TEXT_BYTES) throw new Error('Choose a nonempty lyric file of up to 4 MB.');
    const data = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < data.length) {
      const { bytesRead } = await handle.read(data, length, data.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== info.size) throw new Error('The lyric file changed while reading it. Try again.');
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, length));
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(text)) throw new Error();
      return text;
    } catch { throw new Error('Save the lyrics as UTF-8 text and try again.'); }
  } finally { await handle.close(); }
}

async function sameFile(left, right) {
  if (!left || !right) return false;
  const resolveExisting = file => realpath(file).catch(error => {
    if (error.code === 'ENOENT') return path.resolve(file);
    throw error;
  });
  const [a, b] = await Promise.all([resolveExisting(left), resolveExisting(right)]);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

async function writeText(output, contents, overwrite, beforePublish) {
  await mkdir(path.dirname(output), { recursive: true });
  await operations.writeOutput(output, overwrite, async file => {
    await writeFile(file, contents, 'utf8');
    await beforePublish?.();
  }).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Output already exists. Pass --force to replace it.');
    throw error;
  });
}

export async function formatLyricsFile({ lyricsFile, output, formatting, width, candidate, force, preferences }) {
  const source = path.resolve(lyricsFile);
  const ext = path.extname(source).toLowerCase();
  const inPlace = await sameFile(source, output);
  if (inPlace && ['.json', '.lrc', '.elrc', '.srt'].includes(ext)) {
    throw new Error('Choose a separate text output to preserve the original lyric file.');
  }
  const original = await readLyricText(source);
  const contents = formatLyricText(readTextForLyricFormat(source, original, candidate), formatting ?? width);
  const destination = inPlace ? await realpath(source) : path.resolve(output);
  if (await sameFile(destination, preferences)) throw new Error('Choose an output different from the KaraStudio settings file.');
  await writeText(destination, contents, inPlace || Boolean(force), inPlace ? async () => {
    if (await readLyricText(destination) !== original) throw new Error('The lyric file changed while formatting. Try again.');
  } : undefined);
  return { output: path.resolve(output), lines: contents.trim().split('\n').filter(Boolean).length };
}

function getLyricOutput(output, project) {
  const ext = path.extname(output).toLowerCase();
  const { title, artist, lyrics, durationSeconds, singers } = project;
  if (ext === '.json') return toLyricsJson(title, artist, durationSeconds, lyrics, singers, project);
  if (ext === '.srt') return toSrt(lyrics);
  return toLrc(title, artist, lyrics, project);
}

export async function suppliedLyrics(input, requireTiming = false) {
  const file = path.resolve(input);
  const contents = await readLyricText(file);
  const extension = path.extname(file).toLowerCase();
  if (['.lrc', '.elrc', '.srt', '.json'].includes(extension)) return parseLyricsFile(file, contents);
  if (requireTiming) throw new Error('Use Enhanced LRC, SRT, or KaraStudio JSON with --timing keep.');
  if (extension === '.cdg') throw new Error('CD+G contains graphics. Supply plain text, Enhanced LRC, SRT, or KaraStudio lyrics JSON.');
  return { lines: newLyricLines(contents.replace(/\r\n?/g, '\n'), 0), title: '', artist: '' };
}

async function alignmentSource(stems = [], audio, projectFile, ffmpegPath) {
  if (audio) {
    const audioPath = await operations.localFile(path.resolve(audio), operations.AUDIO_EXTENSIONS);
    const stem = stems.find(stem => stem.path === audioPath) ?? { role: 'other', path: audioPath };
    return { audioPath, isolatedVocal: isIsolatedAlignmentStem(stem) };
  }
  let candidates = stems.filter(stem => stem.role !== 'instrumental');
  while (candidates.length) {
    const candidate = chooseAlignmentStem(candidates);
    try {
      const audioPath = await operations.localFile(candidate.path, operations.AUDIO_EXTENSIONS);
      if (isIsolatedAlignmentStem(candidate)) return { audioPath, isolatedVocal: true };
      const discovered = projectFile && await alignmentMedia.findProjectLeadAudio(projectFile, audioPath, ffmpegPath);
      return { audioPath: discovered || audioPath, isolatedVocal: Boolean(discovered) };
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      candidates = candidates.filter(stem => stem.id !== candidate.id);
    }
  }
  throw new Error('Select an available vocal or original audio file with --audio.');
}

export async function alignFlaggedProject({ file, audio, language, engine, preferences, ffmpegPath, progress }, align) {
  if (await sameFile(file, preferences)) throw new Error('Choose a project path different from the KaraStudio settings file.');
  const project = await loadProject(file);
  const { cues, flagged } = flaggedAlignment.flaggedAlignmentInput({ cues: project.lyrics, ids: project.flaggedCueIds ?? [] });
  const { audioPath } = await alignmentSource(project.stems, audio, file, ffmpegPath);
  const request = await operations.prepareAlignmentInput({ audioPath, language,
    lyrics: cues.filter(cue => flagged.has(cue.id)).map(cue => cue.text) }, engine);
  const plan = flaggedAlignment.prepareFlaggedAlignment({ cues, flagged }, await operations.probeAudio(audioPath, ffmpegPath), engine);
  const { issues, sections } = await flaggedAlignment.alignFlaggedSections(plan, request, ffmpegPath, align, progress ?? (() => {}), () => true);
  const applied = applyFlaggedAlignment(cues, sections, issues);
  const cleared = new Set(applied.resolved);
  const flaggedCueIds = [...flagged].filter(id => !cleared.has(id));
  if (applied.changed.size) {
    const wordTimingDrafts = Object.fromEntries(Object.entries(project.wordTimingDrafts ?? {}).filter(([id]) => !applied.changed.has(id)));
    await saveProject(file, { ...project, lyrics: applied.lyrics, wordTimingDrafts, flaggedCueIds }, { expectedRevision: projectRevision(project) });
  }
  return { project: file, alignedCues: applied.changed.size, flaggedCueIds, issues: applied.issues.map(issue => ({
    firstCue: issue.startIndex + 1, lastCue: issue.endIndex + 1, message: issue.message,
  })) };
}

export async function alignLyricsFromFiles({
  file, lyricsFile, audio, output, force, language, preferences, section, smart, ffmpegPath = 'ffmpeg',
}, align) {
  const projectFile = file ? path.resolve(file) : null;
  if (projectFile && await sameFile(projectFile, preferences)) throw new Error('Choose a project path different from the KaraStudio settings file.');
  const prior = projectFile ? await loadProject(projectFile).catch(error => {
    if (error.code === 'ENOENT' && lyricsFile) return null;
    throw error;
  }) : null;
  const input = lyricsFile ? await suppliedLyrics(lyricsFile) : null;
  const lines = input?.lines ?? prior?.lyrics ?? [];
  if (!lines.length) throw new Error('Import or set the lyrics before aligning.');
  if (section && (!prior || !Number.isSafeInteger(section.first) || section.first < 1 || section.first > lines.length
    || section.last !== undefined && (!Number.isSafeInteger(section.last) || section.last < section.first || section.last > lines.length))) {
    throw new Error('Choose a section within the project’s existing cues.');
  }
  const first = section ? section.first - 1 : 0;
  const last = section?.last ?? lines.length;
  const selected = lines.slice(first, last);
  const { audioPath, isolatedVocal } = await alignmentSource(prior?.stems, audio, prior && projectFile, ffmpegPath);
  if (output && !['.json', '.lrc', '.elrc', '.srt'].includes(path.extname(output).toLowerCase())) throw new Error('Choose an .lrc, .srt, or .json output filename.');
  if (output && (await Promise.all([audioPath, lyricsFile, preferences].map(file => sameFile(file, output)))).includes(true)) {
    throw new Error('Choose an output different from your audio, lyrics, and settings files.');
  }
  if (output && !force && await lstat(output).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return false;
  })) throw new Error('Output already exists. Pass --force to replace it.');
  const request = { audioPath, language, lyrics: selected.map(line => line.text) };
  const result = smart && prior && !input && !section?.range
    ? await smart({
      request, cues: lines, isolatedVocal,
      ...(section ? { startIndex: first, endIndex: last - 1 } : {}),
    }) : await align(request);
  const synced = applyForcedAlignment(selected, result.words, result.duration);
  const lyrics = section ? [...lines.slice(0, first), ...synced, ...lines.slice(last)] : synced;
  const durationSeconds = Math.max(prior?.durationSeconds ?? 0, result.duration);
  let updated = {
    ...songMetadata(input ?? {}), ...prior, schema: projectSchema, version: 1, durationSeconds, lyrics, stems: prior?.stems ?? [],
    title: prior?.title ?? (input?.title || path.parse(audioPath).name),
    artist: prior?.artist ?? (input?.artist || ''),
    ...(input?.singers ? { singers: input.singers } : {}),
  };
  if (section && updated.wordTimingDrafts) {
    const syncedIds = new Set(selected.map(line => line.id));
    updated.wordTimingDrafts = Object.fromEntries(Object.entries(updated.wordTimingDrafts).filter(([id]) => !syncedIds.has(id)));
  }
  const reviewLines = alignmentLinesToReview(synced, result.reviewLineIndexes).map(index => first + index + 1);
  const summary = { project: projectFile, audio: audioPath, alignedWords: result.words.length,
    ...(result.repairedLineCount === undefined ? {} : { repairedLineCount: result.repairedLineCount }),
    ...(reviewLines.length ? { reviewLines } : {}) };
  if (projectFile) {
    if (lyricsFile && !updated.stems.length) {
      updated = await addProjectStems(updated, [audioPath], { durationSeconds: result.duration });
    }
    if (!prior) await mkdir(path.dirname(projectFile), { recursive: true });
    await saveProject(projectFile, updated, prior ? { expectedRevision: projectRevision(prior) } : { createOnly: true });
    return summary;
  }
  if (output) {
    await writeText(output, getLyricOutput(output, updated), Boolean(force));
    return { ...summary, output };
  }
  return { ...summary, durationSeconds, lyrics, ...(updated.singers ? { singers: updated.singers } : {}) };
}
