/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { lyricTextFields, lyricTimingInput, lyricTimingTokens } from './lyric-timing-text';
import { splitLineWords, type WordTimingDrafts } from './manual-timing';
import type { LyricLine, TimedWord } from './project';

export type LyricWordRef = { lineId: string; wordIndex: number };
export type LyricWordClipboard = { text: string; duration: number; singer?: LyricLine['singer'] };

type WordTime = WordTimingDrafts[string][number];
type Unit = { text: string; time: WordTime; group: symbol };
type WordEdit = {
  lines: LyricLine[];
  wordTimingDrafts: WordTimingDrafts;
  selectedId?: string;
  selectedWordIndex?: number;
  affectedIds: string[];
};
type Placement = { at: number; duration: number; newLineId: string; targetLineId?: string };

function completeTime(time: WordTime): time is Pick<TimedWord, 'startSeconds' | 'endSeconds'> {
  const { startSeconds, endSeconds } = time;
  return startSeconds !== undefined && endSeconds !== undefined
    && Number.isFinite(startSeconds) && Number.isFinite(endSeconds) && startSeconds >= 0 && endSeconds >= startSeconds;
}

export function readTimedText(line: LyricLine) {
  const texts = line.words.map(word => word.text);
  if (texts.join('') === line.text) return texts;

  // Some older projects stored timings without the line's inter-word spaces.
  // Keep those timings if the original display text can be matched exactly.
  let end = 0;
  const restored = [];
  for (const text of texts) {
    const word = text.trim();
    const start = line.text.indexOf(word, end);
    if (!word || start < 0 || line.text.slice(end, start).trim()) return null;
    restored.push(line.text.slice(end, start + word.length));
    end = start + word.length;
  }
  const tail = line.text.slice(end);
  if (tail.trim()) return null;
  restored[restored.length - 1] += tail;
  return restored;
}

function readUnits(line: LyricLine, drafts: WordTimingDrafts): Unit[] | null {
  const texts = line.words.length ? readTimedText(line) : lyricTimingTokens(line);
  if (!texts) return null;
  const times = line.words.length ? line.words : Object.hasOwn(drafts, line.id) ? drafts[line.id] : [];
  let group = Symbol();
  return texts.map((text, index) => {
    if (!index || /\s$/.test(texts[index - 1]) || /^\s/.test(text)) group = Symbol();
    const { startSeconds, endSeconds } = times[index] ?? {};
    return { text, time: { startSeconds, endSeconds }, group };
  });
}

function findWord(lines: readonly LyricLine[], drafts: WordTimingDrafts, ref: LyricWordRef) {
  const line = lines.find(line => line.id === ref.lineId);
  if (!line || !Number.isInteger(ref.wordIndex) || ref.wordIndex < 0) return null;
  const units = readUnits(line, drafts);
  const unit = units?.[ref.wordIndex];
  return units && unit ? { line, units, unit, index: ref.wordIndex } : null;
}

function wordText(text: string) {
  const token = text.trim();
  return token && !/\s/.test(token) ? token : null;
}

function packText(units: readonly Unit[], structural: boolean) {
  const tokens = units.map(unit => unit.text);
  if (!structural) return tokens;
  // Preserve authored separators wherever possible. A relocated fragment
  // only joins adjacent fragments of its original lexical word.
  tokens[0] = tokens[0].trimStart();
  tokens[tokens.length - 1] = tokens.at(-1)!.trimEnd();
  for (let index = 1; index < tokens.length; index++) {
    if (units[index - 1].group === units[index].group) {
      tokens[index - 1] = tokens[index - 1].trimEnd();
      tokens[index] = tokens[index].trimStart();
    } else if (!/\s$/.test(tokens[index - 1]) && !/^\s/.test(tokens[index])) {
      tokens[index - 1] += ' ';
    }
  }
  return tokens;
}

function writeCue(line: LyricLine, units: Unit[], drafts: WordTimingDrafts, structural: boolean) {
  const tokens = packText(units, structural);
  const text = tokens.join('');
  const complete = units.flatMap(({ time }, index) => completeTime(time) ? [{ text: tokens[index], ...time }] : []);
  const timingInput = lyricTimingInput({
    ...line, text, timingText: undefined,
    words: tokens.map(text => ({ text, startSeconds: 0, endSeconds: 0 })),
  });
  const cue: LyricLine = { ...line, ...lyricTextFields(timingInput), words: complete.length === units.length ? complete : [] };
  const { [line.id]: previous, ...otherDrafts } = drafts;
  const pending = !cue.words.length && (previous || units.some(({ time }) =>
    time.startSeconds !== undefined || time.endSeconds !== undefined));
  return { cue, drafts: pending ? { ...otherDrafts, [line.id]: units.map(unit => unit.time) } : otherDrafts };
}

function removeUnit(line: LyricLine, units: Unit[], drafts: WordTimingDrafts) {
  if (units.some(unit => unit.text.trim())) return writeCue(line, units, drafts, true);
  const { [line.id]: removed, ...remaining } = drafts;
  return { cue: null, drafts: remaining };
}

export function copyLyricWord(lines: readonly LyricLine[], drafts: WordTimingDrafts, ref: LyricWordRef): LyricWordClipboard | null {
  const source = findWord(lines, drafts, ref);
  if (!source || !completeTime(source.unit.time) || !source.unit.text.trim()) return null;
  const { startSeconds, endSeconds } = source.unit.time;
  return { text: source.unit.text.trim(), duration: endSeconds - startSeconds, singer: source.line.singer };
}

export function editLyricWord(
  lines: readonly LyricLine[], drafts: WordTimingDrafts, ref: LyricWordRef, replacementText: string,
): WordEdit | null {
  const source = findWord(lines, drafts, ref);
  const replacement = wordText(replacementText);
  if (!source || !replacement || replacement === source.unit.text.trim()) return null;
  const { line, units, index, unit } = source;
  const leading = /^\s*/.exec(unit.text)![0];
  const trailing = /\s*$/.exec(unit.text)![0];
  units[index] = { ...unit, text: leading + replacement + trailing };
  const { cue, drafts: wordTimingDrafts } = writeCue(line, units, drafts, false);
  return {
    lines: lines.map(entry => entry === line ? cue : entry), wordTimingDrafts,
    selectedId: line.id, selectedWordIndex: index, affectedIds: [line.id],
  };
}

export function deleteLyricWord(lines: readonly LyricLine[], drafts: WordTimingDrafts, ref: LyricWordRef): WordEdit | null {
  const source = findWord(lines, drafts, ref);
  if (!source) return null;
  const { line, units, index } = source;
  units.splice(index, 1);
  const { cue, drafts: wordTimingDrafts } = removeUnit(line, units, drafts);
  const lineIndex = lines.indexOf(line);
  return {
    lines: lines.flatMap(entry => entry !== line ? [entry] : cue ? [cue] : []),
    wordTimingDrafts,
    selectedId: cue?.id ?? (lines[lineIndex + 1] ?? lines[lineIndex - 1])?.id,
    selectedWordIndex: cue ? Math.min(index, units.length - 1) : undefined,
    affectedIds: [line.id],
  };
}

function cueAt(lines: readonly LyricLine[], at: number, source?: LyricLine) {
  const contains = (line: LyricLine) => line.startSeconds <= at && at < line.endSeconds;
  if (source && contains(source)) return source;
  return lines.find(contains);
}

/** Keep original spacing and syllable joins when moving a group or clipping part of a line. */
export function editTimedUnits(line: LyricLine, selection: ReadonlySet<number>, operation: 'extract' | 'remove' | 'move', delta = 0) {
  const units = readUnits(line, {});
  if (!units || !line.words.length) return null;
  const selected = new Set(units.filter((_, i) => selection.has(i)));
  let next = units;
  if (operation === 'move') {
    const shift = (at: number) => Math.max(0, Math.round((at + delta) * 1e6) / 1e6);
    for (const unit of selected) {
      unit.time = { startSeconds: shift(unit.time.startSeconds!), endSeconds: shift(unit.time.endSeconds!) };
    }
    next = [...units].sort((a, b) => a.time.startSeconds! - b.time.startSeconds!);
  } else next = units.filter(unit => selected.has(unit) === (operation === 'extract'));
  if (!next.length) return null;
  const { cue } = writeCue(line, next, {}, operation !== 'move' || next.some((unit, i) => unit !== units[i]));
  if (operation !== 'remove') {
    cue.startSeconds = Math.min(operation === 'extract' ? Infinity : line.startSeconds, ...cue.words.map(word => word.startSeconds));
    cue.endSeconds = Math.max(operation === 'extract' ? 0 : line.endSeconds, ...cue.words.map(word => word.endSeconds));
  }
  return { cue, indexes: next.flatMap((unit, i) => selected.has(unit) ? [i] : []) };
}

/** Place a timed word or syllable at its requested start without shifting its neighbors. */
export function placeLyricWord(
  lines: readonly LyricLine[], drafts: WordTimingDrafts, word: LyricWordClipboard | LyricWordRef,
  { at, duration, newLineId, targetLineId }: Placement,
): WordEdit | null {
  if (!Number.isFinite(at) || !Number.isFinite(duration) || duration <= 0) return null;
  const source = 'lineId' in word ? findWord(lines, drafts, word) : null;
  const clip = 'lineId' in word ? copyLyricWord(lines, drafts, word) : word;
  if (!clip?.text.trim() || !Number.isFinite(clip.duration) || clip.duration < 0) return null;
  const startSeconds = Math.max(0, Math.min(at, duration));
  const endSeconds = Math.min(duration, startSeconds + clip.duration);
  const target = targetLineId ? lines.find(line => line.id === targetLineId) : cueAt(lines, startSeconds, source?.line);
  if (targetLineId && !target) return null;
  if (source && target === source.line && startSeconds === source.unit.time.startSeconds
    && endSeconds === source.unit.time.endSeconds) return null;

  const next = lines.slice();
  const affected = new Set<string>();
  let wordTimingDrafts = drafts;
  if (source) {
    source.units.splice(source.index, 1);
    affected.add(source.line.id);
    if (target !== source.line) {
      const removed = removeUnit(source.line, source.units, drafts);
      next.splice(next.indexOf(source.line), 1, ...(removed.cue ? [removed.cue] : []));
      wordTimingDrafts = removed.drafts;
    }
  }

  const time = { startSeconds, endSeconds };
  const moved: Unit = { text: clip.text.trim(), group: source && target === source.line ? source.unit.group : Symbol(), time };
  if (!target) {
    if (!newLineId || next.some(line => line.id === newLineId)) return null;
    const before = next.findIndex(line => line.startSeconds > startSeconds);
    next.splice(before < 0 ? next.length : before, 0, { id: newLineId, text: moved.text, singer: clip.singer,
      ...time, words: [{ text: moved.text, ...time }] });
    affected.add(newLineId);
    return { lines: next, wordTimingDrafts, selectedId: newLineId, selectedWordIndex: 0, affectedIds: [...affected] };
  }

  const units = source && target === source.line ? source.units : readUnits(target, drafts);
  if (!units) return null;
  const estimated = splitLineWords(lines, lines.indexOf(target)).words;
  if (!target.words.length && !Object.hasOwn(drafts, target.id)) {
    estimated.forEach(({ startSeconds, endSeconds }, index) => { units[index].time = { startSeconds, endSeconds }; });
  }
  const later = units.findIndex(({ time }, index) => (time.startSeconds ?? estimated[index]?.startSeconds ?? target.endSeconds) > startSeconds);
  const selectedWordIndex = later < 0 ? units.length : later;
  if (source && target === source.line && selectedWordIndex === source.index) moved.text = source.unit.text;
  units.splice(selectedWordIndex, 0, moved);
  const { cue, drafts: updatedDrafts } = writeCue({
    ...target, startSeconds: Math.min(target.startSeconds, startSeconds), endSeconds: Math.max(target.endSeconds, endSeconds),
  }, units, wordTimingDrafts, true);
  next[next.indexOf(target)] = cue;
  affected.add(target.id);
  return { lines: next, wordTimingDrafts: updatedDrafts, selectedId: target.id, selectedWordIndex, affectedIds: [...affected] };
}
