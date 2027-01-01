import { metadataFromOptions, songMetadata } from '../domain/song-metadata.ts';
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { newLyricLines, seedTimedWords } from '../domain/project.ts';
import { editLyricTimingText, lyricTimingTokens } from '../domain/lyric-timing-text.ts';
import { findLyrics, replaceLyrics } from '../domain/lyric-search.ts';
import { copyBlocks, moveBlocks, pasteBlocks } from '../domain/waveform-selection.ts';
import { shiftLyricTimings } from '../domain/shift-lyrics.ts';
import { parseLyricsFile, parseStamp } from '../domain/lyrics-formats.ts';
import { mapJsonLyrics } from '../domain/json-lyric-mapping.ts';
import { loadProject, projectRevision, projectSchema, saveProject, stemRoles } from '../domain/project-file.mjs';
import { defaultProjectFile } from '../domain/project-filename.mjs';
import { normalizeFlaggedCueIds } from '../domain/alignment-review.ts';
import { applyLyricLineSplit, planLyricLineSplit } from '../domain/split-lyric-line.ts';
import { mergeAdjacentCues, removeLyricCue } from '../domain/cue-edits.ts';
import { completedDraftWords, splitLineWords } from '../domain/manual-timing.ts';
import { suggestLyricSyllables } from '../domain/lyric-syllables.ts';
import { moveSyllableBoundary, syllableGroups } from '../domain/syllable-boundaries.ts';
import { activeSingerCount, getLyricSinger, getStudioSinger, singerSlots } from '../domain/singers.ts';
import { singerLyricColors, updateSingerAppearance } from '../domain/lyric-style.ts';
import { normalizeHexColor } from '../domain/brand-palette.ts';
import { editWaveformTiming, mapCueTime } from '../domain/waveform-timing.ts';
import operations from '../main/studio-operations.cjs';

export { loadProject, projectRevision, saveProject } from '../domain/project-file.mjs';

const { AUDIO_EXTENSIONS: audioExtensions, BACKGROUND_EXTENSIONS: backgroundExtensions } = operations;
const stemLimit = 24;

function option(options, name) {
  const value = options[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`--${name} needs a value.`);
  return value;
}

function flag(options, name) {
  const value = options[name];
  if (value === undefined) return false;
  if (value !== true) throw new Error(`--${name} is a switch and takes no value.`);
  return true;
}

function count(positionals, min, max, usage) {
  if (positionals.length < min || positionals.length > max) {
    throw Object.assign(new Error(`Usage: ${usage}`), { exitCode: 2 });
  }
}

function number(value, label, max = Infinity) {
  const result = typeof value === 'number' ? value : Number(value);
  if (value === '' || (typeof value === 'string' && !value.trim()) || !Number.isFinite(result) || result < 0 || result > max) {
    throw new Error(max === Infinity ? `${label} must be a nonnegative number.` : `${label} must be between 0 and ${max}.`);
  }
  return result;
}

function timeOption(options, name) {
  const value = option(options, name);
  if (value === undefined) return undefined;
  return value.includes(':') ? parseStamp(value) : number(value, `--${name}`);
}

function withDuration(project) {
  return Math.max(project.durationSeconds, 0, ...project.stems.map(stem => stem.durationSeconds));
}

export function projectFile(args) {
  const file = option(args.options, 'project');
  return file === undefined ? defaultProjectFile() : resolve(file);
}

async function localFile(value, extensions, label) {
  const file = resolve(value);
  if (extensions && !extensions.has(extname(file).toLowerCase())) {
    throw new Error(`Unsupported ${label} file: ${file}`);
  }
  const info = await stat(file);
  if (!info.isFile() || info.size === 0) throw new Error(`Expected a non-empty ${label} file: ${file}`);
  return file;
}

function roleOption(options) {
  const role = option(options, 'role');
  if (role !== undefined && !stemRoles.includes(role)) {
    throw new Error(`--role must be one of ${stemRoles.join(', ')}.`);
  }
  return role;
}

function volumeOption(options) {
  const value = option(options, 'volume');
  return value === undefined ? undefined : number(value, '--volume', 1);
}

function findIndex(items, key, label) {
  const byId = items.findIndex(item => item.id === key);
  if (byId !== -1) return byId;
  const index = /^[1-9]\d*$/.test(key) ? Number(key) - 1 : -1;
  if (index >= 0 && index < items.length) return index;
  throw new Error(`No ${label} matches "${key}". Use an ID or a one-based index.`);
}

function lyricIndexes(lines, positional, { allByDefault = false } = {}) {
  return new Set((!positional.length && allByDefault || positional.length === 1 && positional[0] === 'all')
    ? lines.keys() : positional.map(key => findIndex(lines, key, 'line')));
}

function offsetMilliseconds(options) {
  const rawOffset = option(options, 'offset-ms');
  const offsetMs = Number(rawOffset);
  if (!rawOffset || !/^[+-]?\d+$/.test(rawOffset) || !Number.isSafeInteger(offsetMs)) {
    throw Object.assign(new Error('Provide a signed whole number of milliseconds with --offset-ms. For example, --offset-ms=-250.'), { exitCode: 2 });
  }
  return offsetMs;
}

function blockReference(lines, selector) {
  const match = /^(.+):(\d+)$/.exec(selector);
  const lineId = match?.[1] ?? selector;
  const line = lines[findIndex(lines, lineId, 'line')];
  if (!match) return { lineId: line.id };
  const wordIndex = Number(match[2]) - 1;
  if (!line.words[wordIndex]) throw new Error('No timed word matches ' + selector + '. Use one-based line:word indexes.');
  return { lineId: line.id, wordIndex };
}

function requiredTime(options, name) {
  const value = timeOption(options, name);
  if (value === undefined) throw Object.assign(new Error(`Supply --${name} in seconds or as a lyric timestamp.`), { exitCode: 2 });
  return value;
}

export async function addProjectStems(project, files, options = {}) {
  const { probeAudio, ffmpegPath, role = 'other', roles = {}, voice = '', volume = 1, name, durationSeconds } = options;
  if (project.stems.length + files.length > stemLimit) {
    throw new Error(`Add up to ${stemLimit} stems per project.`);
  }
  if (name !== undefined && files.length !== 1) throw new Error('--name applies to a single stem.');
  const stems = [...project.stems];
  for (const source of files) {
    const path = await localFile(source, audioExtensions, 'audio');
    if (durationSeconds === undefined && !probeAudio) throw new Error('Set --duration or configure FFmpeg to measure the stem.');
    const duration = number(durationSeconds ?? await probeAudio(path, ffmpegPath), 'Stem duration');
    const assignedRole = roles[path] ?? roles[source] ?? role;
    stems.push({ id: randomUUID(), name: name ?? basename(path), role: assignedRole, voice, path, durationSeconds: duration, volume });
  }
  const result = { ...project, stems };
  return { ...result, durationSeconds: withDuration(result) };
}

function withTiming(cue, options) {
  const startSeconds = timeOption(options, 'start') ?? cue.startSeconds;
  const endSeconds = timeOption(options, 'end') ?? cue.endSeconds;
  if (endSeconds < startSeconds) throw new Error('The cue end must be at or after its start.');
  return { ...cue, startSeconds, endSeconds };
}

function updateMetadata(project, options) {
  const { bpm, key, trackNumber, studio, djCode, ...rest } = project;
  return {
    ...rest, ...metadataFromOptions(options, project),
    title: option(options, 'title') ?? project.title,
    artist: option(options, 'artist') ?? project.artist,
    durationSeconds: timeOption(options, 'duration') ?? project.durationSeconds,
  };
}

function parseJson(content, label) {
  try {
    return JSON.parse(content.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(label + ' must contain valid JSON.');
  }
}

async function importLyrics(project, source, mapping) {
  const input = await localFile(source, null, 'lyric');
  const extension = extname(input).toLowerCase();
  if (mapping !== undefined && extension !== '.json') throw new Error('--mapping requires a JSON lyrics file.');
  if (extension === '.cdg') {
    await operations.readCdg(input);
    return { ...project, importedCdg: input };
  }
  const contents = await readFile(input, 'utf8');
  if (extension === '.txt') return withUntimedLyrics(project, contents);
  const imported = mapping === undefined
    ? parseLyricsFile(input, contents.replace(/^\uFEFF/, ''))
    : mapJsonLyrics(
        parseJson(contents, 'Source lyrics'),
        parseJson(await readFile(await localFile(mapping, null, 'mapping'), 'utf8'), 'Lyrics mapping'),
      );
  if (!imported.lines.length) throw new Error('The file contains no timed lyrics. Import a .txt file for plain text.');
  return {
    ...project,
    ...songMetadata(imported),
    title: imported.title || project.title,
    artist: imported.artist || project.artist,
    lyrics: imported.lines,
    ...(imported.singers ? { singers: imported.singers } : {}),
  };
}

function withUntimedLyrics(project, text) {
  const lyrics = newLyricLines(text.replace(/^\uFEFF/, ''), project.durationSeconds || 240);
  if (!lyrics.length) throw new Error('Provide at least one line of lyric text.');
  return { ...project, lyrics };
}

async function runProject(action, project, positional, options) {
  switch (action) {
    case 'metadata':
      count(positional, 0, 0, 'project metadata [--title <title>] [--artist <artist>] [--duration <seconds>]');
      return updateMetadata(project, options);
    case 'backdrop': {
      count(positional, 0, 1, 'project backdrop [<image-or-video>] [--loop | --no-loop] | project backdrop --clear');
      const loop = flag(options, 'loop');
      const noLoop = flag(options, 'no-loop');
      if (loop && noLoop) throw new Error('Choose --loop or --no-loop.');
      if (flag(options, 'clear')) {
        if (positional.length || loop || noLoop) throw new Error('Choose backdrop media or use --clear.');
        return { ...project, backgroundPath: null, backgroundLoop: true };
      }
      if (!positional.length && (!project.backgroundPath || (!loop && !noLoop))) {
        throw new Error('Choose a backdrop image or video, adjust looping on an existing backdrop, or use --clear.');
      }
      const backgroundPath = positional.length ? await localFile(positional[0], backgroundExtensions, 'backdrop') : project.backgroundPath;
      return { ...project, backgroundPath, backgroundLoop: !noLoop };
    }
    default:
      throw new Error(`Unknown project action: ${action}`);
  }
}

async function runStems(action, project, positional, options, probeAudio) {
  switch (action) {
    case 'add':
      count(positional, 1, stemLimit, 'stems add <audio> [<audio> ...]');
      return addProjectStems(project, positional, {
        probeAudio, ffmpegPath: option(options, 'ffmpeg'), role: roleOption(options),
        voice: option(options, 'voice'), name: option(options, 'name'), volume: volumeOption(options),
        durationSeconds: timeOption(options, 'duration'),
      });
    case 'edit': {
      count(positional, 1, 1, 'stems edit <stem ID or index> [--role <role>] [--voice <voice>] [--volume <0–1>]');
      const index = findIndex(project.stems, positional[0], 'stem');
      const current = project.stems[index];
      const source = option(options, 'path');
      const path = source === undefined ? current.path : await localFile(source, audioExtensions, 'audio');
      let durationSeconds = timeOption(options, 'duration');
      if (durationSeconds === undefined && source !== undefined) {
        if (!probeAudio) throw new Error('Set --duration or configure FFmpeg to measure the stem.');
        durationSeconds = number(await probeAudio(path, option(options, 'ffmpeg')), 'Stem duration');
      }
      const stems = project.stems.slice();
      stems[index] = {
        ...current,
        path,
        name: option(options, 'name') ?? current.name,
        voice: option(options, 'voice') ?? current.voice,
        role: roleOption(options) ?? current.role,
        volume: volumeOption(options) ?? current.volume,
        durationSeconds: durationSeconds ?? current.durationSeconds,
      };
      const result = { ...project, stems };
      return { ...result, durationSeconds: withDurationAfterStemEdit(project, result) };
    }
    case 'remove': {
      count(positional, 1, stemLimit, 'stems remove <stem ID or index> [<stem ID or index> ...]');
      const indexes = new Set(positional.map(key => findIndex(project.stems, key, 'stem')));
      const result = { ...project, stems: project.stems.filter((_stem, index) => !indexes.has(index)) };
      return { ...result, durationSeconds: withDurationAfterStemEdit(project, result) };
    }
    default:
      throw new Error(`Unknown stems action: ${action}`);
  }
}

function withDurationAfterStemEdit(prior, current) {
  const priorStemDuration = Math.max(0, ...prior.stems.map(stem => stem.durationSeconds));
  const nextStemDuration = Math.max(0, ...current.stems.map(stem => stem.durationSeconds));
  // Retain any longer duration the user entered independently of the stems.
  return prior.durationSeconds === priorStemDuration ? nextStemDuration : Math.max(prior.durationSeconds, nextStemDuration);
}

function withWordTimes(line, words) {
  return {
    ...line, words,
    startSeconds: Math.min(...words.map(word => word.startSeconds)),
    endSeconds: Math.max(...words.map(word => word.endSeconds)),
  };
}

function editWord(project, lineIndex, key, options) {
  const lyrics = project.lyrics.slice();
  const prior = lyrics[lineIndex];
  const savedDrafts = project.wordTimingDrafts ?? {};
  if (Object.hasOwn(savedDrafts, prior.id)) {
    const drafts = { ...savedDrafts };
    const draft = drafts[prior.id].slice();
    const index = findIndex(draft, key, 'word');
    const startSeconds = timeOption(options, 'start') ?? draft[index].startSeconds;
    const endSeconds = timeOption(options, 'end') ?? draft[index].endSeconds;
    if (startSeconds !== undefined && endSeconds !== undefined && endSeconds < startSeconds) {
      throw new Error('The cue end must be at or after its start.');
    }
    draft[index] = { startSeconds, endSeconds };
    const words = completedDraftWords(prior, draft);
    if (words) {
      lyrics[lineIndex] = withWordTimes(prior, words);
      delete drafts[prior.id];
    } else drafts[prior.id] = draft;
    return { ...project, lyrics, wordTimingDrafts: drafts };
  }
  const [line] = seedTimedWords([prior]);
  const wordIndex = findIndex(line.words, key, 'word');
  const words = line.words.slice();
  words[wordIndex] = withTiming(words[wordIndex], options);
  lyrics[lineIndex] = withWordTimes(line, words);
  return { ...project, lyrics };
}

async function runLyrics(action, project, positional, options, alignmentLanguage) {
  switch (action) {
    case 'import':
      count(positional, 1, 1, 'lyrics import <file> [--mapping <mapping.json>]');
      return importLyrics(project, positional[0], option(options, 'mapping'));
    case 'set': {
      count(positional, 0, 1, 'lyrics set <text-file> | lyrics set --text <lyrics>');
      const text = option(options, 'text');
      if (text !== undefined && positional.length) throw new Error('Supply a lyric file or use --text.');
      if (text !== undefined) return withUntimedLyrics(project, text);
      if (!positional.length) throw new Error('Supply a lyric file or use --text.');
      return withUntimedLyrics(project, await readFile(await localFile(positional[0], null, 'lyric'), 'utf8'));
    }
    case 'line': {
      count(positional, 1, 1, 'lyrics line <line ID or index> [--text <lyrics>] [--start <seconds>] [--end <seconds>]');
      const index = findIndex(project.lyrics, positional[0], 'line');
      const lyrics = project.lyrics.slice(), line = lyrics[index];
      const text = option(options, 'text');
      const drafts = { ...project.wordTimingDrafts };
      let edited = text === undefined ? line : editLyricTimingText(line, text);
      if (edited !== line) {
        if (!line.words.length && edited.text === line.text && !Object.hasOwn(drafts, line.id)
          && lyricTimingTokens(edited).length > lyricTimingTokens(line).length) {
          const { words } = splitLineWords(project.lyrics, index);
          if (words.length) edited = editLyricTimingText({ ...line, words }, text, 'even');
        }
        delete drafts[line.id];
      }
      lyrics[index] = withTiming(edited, options);
      return { ...project, lyrics, wordTimingDrafts: drafts };
    }
    case 'resize': {
      count(positional, 1, 1, 'lyrics resize <line ID or index> [--start <time>] [--end <time>]');
      const index = findIndex(project.lyrics, positional[0], 'line');
      const line = project.lyrics[index];
      const start = timeOption(options, 'start'), end = timeOption(options, 'end');
      if (start === undefined && end === undefined) throw Object.assign(new Error('Supply --start or --end.'), { exitCode: 2 });
      if ((end ?? line.endSeconds) <= (start ?? line.startSeconds)) throw new Error('The resized cue end must be after its start.');
      const duration = project.durationSeconds || Math.max(line.endSeconds, end ?? 0);
      const changes = [
        { type: 'start', delta: (start ?? line.startSeconds) - line.startSeconds },
        { type: 'end', delta: (end ?? line.endSeconds) - line.endSeconds },
      ];
      // Expand the right edge first if both new boundaries are after the original cue.
      if (start !== undefined && start >= line.endSeconds) changes.reverse();
      const resized = changes.reduce((cue, { type, delta }) => editWaveformTiming(cue, { type }, delta, duration), line);
      if (resized === line) return project;
      const lyrics = project.lyrics.slice();
      lyrics[index] = resized;
      const wordTimingDrafts = { ...project.wordTimingDrafts };
      if (Object.hasOwn(wordTimingDrafts, line.id)) {
        wordTimingDrafts[line.id] = wordTimingDrafts[line.id].map(word => ({
          startSeconds: word.startSeconds === undefined ? undefined : mapCueTime(line, resized, word.startSeconds),
          endSeconds: word.endSeconds === undefined ? undefined : mapCueTime(line, resized, word.endSeconds),
        }));
      }
      return { ...project, lyrics, wordTimingDrafts };
    }
    case 'word':
      count(positional, 2, 2, 'lyrics word <line ID or index> <word index> [--start <seconds>] [--end <seconds>]');
      return editWord(project, findIndex(project.lyrics, positional[0], 'line'), positional[1], options);
    case 'split': {
      count(positional, 1, 1, 'lyrics split <line ID or index> --at <time>');
      const index = findIndex(project.lyrics, positional[0], 'line');
      const line = project.lyrics[index];
      const draft = project.wordTimingDrafts?.[line.id];
      if (draft?.length) throw new Error('Complete the draft word timings before splitting this cue.');
      const planned = planLyricLineSplit(line, requiredTime(options, 'at'));
      if (!planned) throw new Error('Choose a time inside a cue with at least two words and a usable split boundary.');
      const [left, right] = applyLyricLineSplit(planned, randomUUID());
      const lyrics = project.lyrics.slice();
      lyrics.splice(index, 1, left, right);
      const flags = project.flaggedCueIds ?? [];
      return { ...project, lyrics, flaggedCueIds: flags.includes(line.id) ? [...flags, right.id] : flags };
    }
    case 'merge': {
      count(positional, 2, 2, 'lyrics merge <line ID or index> <previous|next>');
      const index = findIndex(project.lyrics, positional[0], 'line'), direction = positional[1];
      if (direction !== 'previous' && direction !== 'next') throw Object.assign(new Error('Choose previous or next.'), { exitCode: 2 });
      const first = direction === 'previous' ? index - 1 : index;
      if (!project.lyrics[first] || !project.lyrics[first + 1]) throw new Error(`This cue has no ${direction} neighbor.`);
      const result = mergeAdjacentCues(project.lyrics, project.wordTimingDrafts ?? {}, first);
      if (!result) throw new Error('These cues could not be merged with their current word timings.');
      const flags = new Set(project.flaggedCueIds);
      if (flags.delete(result.removed.id)) flags.add(result.line.id);
      return { ...project, lyrics: result.lines, wordTimingDrafts: result.wordTimingDrafts, flaggedCueIds: [...flags] };
    }
    case 'delete': {
      count(positional, 1, 1, 'lyrics delete <line ID or index>');
      const index = findIndex(project.lyrics, positional[0], 'line'), id = project.lyrics[index].id;
      const result = removeLyricCue(project.lyrics, project.wordTimingDrafts ?? {}, id);
      return { ...project, lyrics: result.lines, wordTimingDrafts: result.wordTimingDrafts,
        flaggedCueIds: (project.flaggedCueIds ?? []).filter(value => value !== id) };
    }
    case 'split-words': {
      count(positional, 1, Infinity, 'lyrics split-words <line ID or index> ...');
      const indexes = lyricIndexes(project.lyrics, positional);
      const drafts = { ...project.wordTimingDrafts };
      const lyrics = project.lyrics.map((line, index) => {
        if (!indexes.has(index) || line.words.length || Object.hasOwn(drafts, line.id) || !line.text.trim()) return line;
        const { words, draft } = splitLineWords(project.lyrics, index);
        if (words.length) return withWordTimes(line, words);
        if (draft.length) drafts[line.id] = draft;
        return line;
      });
      return { ...project, lyrics, wordTimingDrafts: drafts };
    }
    case 'suggest-syllables': {
      const indexes = lyricIndexes(project.lyrics, positional, { allByDefault: true });
      const language = option(options, 'language') ?? alignmentLanguage ?? 'en';
      if (language !== 'auto' && !/^en(?:-|$)/i.test(language)) {
        throw new Error('Syllable suggestions are available for English. Use slash-separated parts in lyrics line --text for other languages.');
      }
      const drafts = project.wordTimingDrafts ?? {};
      const lyrics = project.lyrics.map((line, index) => {
        if (!indexes.has(index) || Object.hasOwn(drafts, line.id)) return line;
        const base = line.words.length ? line : { ...line, words: splitLineWords(project.lyrics, index).words };
        const suggested = suggestLyricSyllables(base, language === 'auto' ? 'en' : language);
        return suggested.splitWords ? suggested.line : line;
      });
      return { ...project, lyrics };
    }
    case 'boundary': {
      count(positional, 2, 2, 'lyrics boundary <line ID or index> <timed-part index> --at <time>');
      const index = findIndex(project.lyrics, positional[0], 'line');
      const line = project.lyrics[index];
      const left = findIndex(line.words, positional[1], 'timed part');
      const group = syllableGroups(line).find(group => left >= group.first && left < group.last);
      if (!group) throw new Error('Choose the timed syllable immediately before a divider within the same word.');
      const words = moveSyllableBoundary(line.words, group, left, requiredTime(options, 'at'));
      const lyrics = project.lyrics.slice();
      lyrics[index] = { ...line, words };
      return { ...project, lyrics };
    }
    case 'flag': {
      count(positional, 1, Infinity, 'lyrics flag <line ID or index> ... [--clear]');
      const indexes = lyricIndexes(project.lyrics, positional);
      const flags = new Set(project.flaggedCueIds);
      const clear = flag(options, 'clear');
      for (const index of indexes) {
        const line = project.lyrics[index];
        if (clear) flags.delete(line.id);
        else if (line.text.trim()) flags.add(line.id);
      }
      if (!clear && ![...indexes].some(index => project.lyrics[index].text.trim())) {
        throw new Error('Choose at least one lyric cue with text to mark for AI Sync.');
      }
      return { ...project, flaggedCueIds: [...flags] };
    }
    case 'remove-cdg':
      count(positional, 0, 0, 'lyrics remove-cdg');
      return { ...project, importedCdg: null };
    default:
      throw new Error(`Unknown lyrics action: ${action}`);
  }
}

function singerSlot(value) {
  const slot = singerSlots.find(slot => String(slot) === value);
  if (slot === undefined) throw Object.assign(new Error('Choose a singer slot between 1 and 4.'), { exitCode: 2 });
  return slot;
}

function withSinger(line, slot) {
  if (getLyricSinger(line) === slot) return line;
  const { singer: _singer, ...cue } = line;
  return slot === 1 ? cue : { ...cue, singer: slot };
}

function singerRoster(project, count = activeSingerCount(project.lyrics, project.singers)) {
  return singerSlots.slice(0, count).map(slot => getStudioSinger(slot, project.singers, project.lyricStyle.highlightColor));
}

function singerColorOption(value) {
  if (value.toLowerCase() === 'auto') return undefined;
  const color = normalizeHexColor('#' + value.replace(/^#/, ''), true);
  if (!color) throw new Error('Choose a hex singer color such as #007bff or #007bff80, or use auto.');
  return color;
}

function runSingers(action, project, positional, options) {
  const active = activeSingerCount(project.lyrics, project.singers);
  switch (action) {
    case 'count': {
      count(positional, 1, 1, 'singers count <1-4> [--reassign]');
      const total = singerSlot(positional[0]);
      if (total === active) return project;
      if (project.lyrics.some(line => getLyricSinger(line) > total) && !flag(options, 'reassign')) {
        throw new Error('Use --reassign to move cues from the removed singers to Singer 1.');
      }
      const lyrics = project.lyrics.map(line => getLyricSinger(line) > total ? withSinger(line, 1) : line);
      if (total === 1) {
        const first = singerRoster(project, 1)[0];
        const lyricStyle = project.lyricStyle.singerColors ? project.lyricStyle : { ...project.lyricStyle, highlightColor: first.color };
        return { ...project, lyrics, singers: [], lyricStyle };
      }
      return { ...project, lyrics, singers: singerRoster(project, total) };
    }
    case 'edit': {
      count(positional, 1, 1, 'singers edit <slot> [--name <name>] [--color <hex|auto>] [--upcoming-color <hex|auto>]');
      const slot = singerSlot(positional[0]);
      const name = option(options, 'name');
      const color = option(options, 'color');
      const upcoming = option(options, 'upcoming-color');
      let updated = project;
      if (color !== undefined || upcoming !== undefined) {
        const patch = { ...(color === undefined ? {} : { color: singerColorOption(color) }),
          ...(upcoming === undefined ? {} : { upcomingColor: singerColorOption(upcoming) }) };
        updated = { ...project, lyricStyle: updateSingerAppearance(project.lyricStyle, project.singers, slot, patch) };
      }
      if (name === undefined) return updated;
      if (slot > active) throw new Error('Set a larger singer count before renaming this slot.');
      if (name.length > 80) throw new Error('Singer names can contain up to 80 characters.');
      const singers = singerRoster(project);
      singers[slot - 1] = { ...singers[slot - 1], name };
      return { ...updated, singers };
    }
    case 'assign': {
      count(positional, 2, Infinity, 'singers assign <slot> <line ID or index> ...');
      const slot = singerSlot(positional[0]);
      if (slot > active) throw new Error('Set a larger singer count before assigning this slot.');
      const indexes = lyricIndexes(project.lyrics, positional.slice(1));
      return { ...project, lyrics: project.lyrics.map((line, index) => indexes.has(index) ? withSinger(line, slot) : line) };
    }
    default:
      throw new Error(`Unknown singers action: ${action}`);
  }
}

export async function projectCommand(group, action, args, { probeAudio, expectedRevision, alignmentLanguage, videoExportOptions } = {}) {
  const projectPath = projectFile(args);
  const { positional, options } = args;
  if (group === 'project' && action === 'init') {
    count(positional, 0, 0, 'project init [--title <title>] [--artist <artist>] [--project <file>]');
    const empty = { schema: projectSchema, version: 1, videoExportOptions, title: '', artist: '', durationSeconds: 0, stems: [], lyrics: [] };
    const project = await saveProject(projectPath, updateMetadata(empty, options), { createOnly: !flag(options, 'force') });
    return { projectPath, project };
  }
  const project = await loadProject(projectPath);
  const revision = projectRevision(project);
  if (expectedRevision !== undefined && expectedRevision !== revision) {
    throw new Error('The project changed on disk. Reload it and repeat the operation.');
  }
  if (group === 'project' && action === 'info') {
    count(positional, 0, 0, 'project info');
    return { projectPath, project };
  }
  if (group === 'stems' && action === 'list') {
    count(positional, 0, 0, 'stems list');
    return { projectPath, stems: project.stems };
  }
  if (group === 'lyrics' && action === 'show') {
    count(positional, 0, 1, 'lyrics show [<line ID or index>]');
    const lyrics = positional.length ? [project.lyrics[findIndex(project.lyrics, positional[0], 'line')]] : project.lyrics;
    const drafts = Object.fromEntries(lyrics.flatMap(({ id }) => Object.hasOwn(project.wordTimingDrafts ?? {}, id) ? [[id, project.wordTimingDrafts[id]]] : []));
    return { projectPath, lyrics, importedCdg: project.importedCdg, flaggedCueIds: normalizeFlaggedCueIds(project.flaggedCueIds, lyrics), wordTimingDrafts: drafts };
  }
  if (group === 'lyrics' && action === 'flags') {
    count(positional, 0, 0, 'lyrics flags');
    const ids = new Set(project.flaggedCueIds);
    const flaggedCues = project.lyrics.flatMap((line, index) => ids.has(line.id) ? [{ cue: index + 1, ...line }] : []);
    return { projectPath, flaggedCues };
  }
  if (group === 'singers' && action === 'list') {
    count(positional, 0, 0, 'singers list');
    const singers = singerRoster(project).map((singer, index, roster) => {
      const slot = singerSlots[index];
      const { activeColor, inactiveColor } = singerLyricColors(project.lyricStyle, slot, project.singers, roster.length > 1);
      return { slot, name: singer.name, color: activeColor, upcomingColor: inactiveColor,
        cues: project.lyrics.filter(line => getLyricSinger(line) === slot).length };
    });
    return { projectPath, singers };
  }
  if (group === 'lyrics' && (action === 'find' || action === 'replace')) {
    const length = action === 'find' ? 1 : 2;
    count(positional, length, length, 'lyrics ' + action + ' <pattern>' + (length === 2 ? ' <replacement>' : '') + ' [--regex] [--case-sensitive]');
    let hits;
    try {
      hits = findLyrics(project.lyrics, { pattern: positional[0], regex: flag(options, 'regex'), caseSensitive: flag(options, 'case-sensitive') });
    } catch (error) { throw Object.assign(error, { exitCode: 2 }); }
    if (action === 'find') return { projectPath, matches: hits.map(({ cue, lineId, text, index, startSeconds, wordIndex }) => ({
      cue, lineId, text, index, startSeconds, ...(wordIndex === undefined ? {} : { word: wordIndex + 1 }), line: project.lyrics[cue - 1].text,
    })) };
    const selected = flag(options, 'first') ? hits.slice(0, 1) : hits;
    const result = replaceLyrics(project.lyrics, project.wordTimingDrafts ?? {}, selected, positional[1]);
    if (result.affectedIds.length) await saveProject(projectPath, { ...project, lyrics: result.lines, wordTimingDrafts: result.wordTimingDrafts }, { expectedRevision: revision });
    return { projectPath, matches: selected.length, changedLines: result.affectedIds.length };
  }
  if (group === 'lyrics' && (action === 'copy' || action === 'move')) {
    count(positional, 1, Infinity, 'lyrics ' + action + ' <line[:word]> ... ' + (action === 'copy' ? '--at <time>' : '--offset-ms <milliseconds>'));
    const blocks = positional.map(selector => blockReference(project.lyrics, selector));
    const drafts = project.wordTimingDrafts ?? {};
    const duration = project.durationSeconds || Infinity;
    let result;
    if (action === 'copy') {
      const clip = copyBlocks(project.lyrics, drafts, blocks);
      if (!clip) throw new Error('The selection could not be copied. Check its word timings.');
      result = pasteBlocks(project.lyrics, drafts, clip, requiredTime(options, 'at'), duration);
      if (!result) throw new Error('The selection does not fit at this time. Choose an earlier point.');
    } else {
      result = moveBlocks(project.lyrics, drafts, blocks, offsetMilliseconds(options) / 1000, duration);
      if (!result) return { projectPath, affectedIds: [], offsetMs: 0 };
    }
    await saveProject(projectPath, { ...project, lyrics: result.lines, wordTimingDrafts: result.wordTimingDrafts }, { expectedRevision: revision });
    return { projectPath, affectedIds: result.affectedIds, ...(action === 'move' ? { offsetMs: Math.round(result.delta * 1e6) / 1000 } : {}) };
  }
  if (group === 'lyrics' && action === 'shift') {
    const offsetMs = offsetMilliseconds(options);
    if (!project.lyrics.length) throw new Error('Import or set lyrics before shifting their timing.');
    const indexes = lyricIndexes(project.lyrics, positional, { allByDefault: true });
    const selected = new Set(Array.from(indexes, index => project.lyrics[index].id));
    const { lines, drafts, delta } = shiftLyricTimings(project.lyrics, project.wordTimingDrafts ?? {}, selected, offsetMs / 1000,
      project.durationSeconds || undefined);
    const saved = delta ? await saveProject(projectPath, { ...project, lyrics: lines, wordTimingDrafts: drafts }, { expectedRevision: revision }) : project;
    return { projectPath, project: saved, shiftedLines: delta ? selected.size : 0, offsetMs: Math.round(delta * 1e6) / 1000 };
  }
  let updated;
  if (group === 'project') updated = await runProject(action, project, positional, options);
  else if (group === 'stems') updated = await runStems(action, project, positional, options, probeAudio);
  else if (group === 'lyrics') updated = await runLyrics(action, project, positional, options, alignmentLanguage);
  else if (group === 'singers') updated = runSingers(action, project, positional, options);
  else throw new Error(`Unknown command group: ${group}`);
  const saved = updated === project ? project : await saveProject(projectPath, updated, { expectedRevision: revision });
  return { projectPath, project: saved };
}
