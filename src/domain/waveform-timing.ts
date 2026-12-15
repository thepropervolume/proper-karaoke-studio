/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine, TimedWord } from './project';
import { shiftLyricTimings } from './shift-lyrics';
import { clamp } from './waveform-viewport';

export type WaveformTimingEdit = { type: 'move' | 'start' | 'end'; wordIndex?: number };
export type WaveformTimingField = 'startSeconds' | 'endSeconds';

type Span = Pick<LyricLine, WaveformTimingField>;
const minimumSpan = .001;

function validSpan(span: Span) {
  return Number.isFinite(span.startSeconds) && Number.isFinite(span.endSeconds)
    && span.startSeconds >= 0 && span.endSeconds >= span.startSeconds;
}

/** Transform any existing or draft boundary along with its cue. */
export function mapCueTime(before: Span, after: Span, seconds: number) {
  const length = before.endSeconds - before.startSeconds;
  const scale = length > 0 ? (after.endSeconds - after.startSeconds) / length : 1;
  return Math.max(0, after.startSeconds + (seconds - before.startSeconds) * scale);
}

function resizeSpan(span: Span, edge: 'start' | 'end', delta: number, minimum: number, maximum: number): Span {
  const { startSeconds, endSeconds } = span;
  // A legacy short interval can stay as short as it originally was.
  const length = endSeconds - startSeconds;
  const margin = length > 0 ? Math.min(length, minimumSpan) : minimumSpan;
  if (edge === 'start') {
    const right = Math.max(startSeconds, endSeconds - margin);
    return { startSeconds: clamp(startSeconds + delta, minimum, right), endSeconds };
  }
  const left = Math.min(maximum, startSeconds + margin);
  return { startSeconds, endSeconds: clamp(endSeconds + delta, left, maximum) };
}

function replaceWord(line: LyricLine, index: number, word: TimedWord, times: Span) {
  if (times.startSeconds === word.startSeconds && times.endSeconds === word.endSeconds) return line;
  const words = line.words.slice();
  words[index] = { ...word, ...times };
  return { ...line, words };
}

function editWord(line: LyricLine, index: number, type: WaveformTimingEdit['type'], delta: number, duration: number) {
  const word = line.words[index];
  if (!word || !validSpan(word)) return line;
  const { startSeconds: start, endSeconds: end } = word;
  const previousEnd = line.words[index - 1]?.endSeconds ?? line.startSeconds;
  const nextStart = line.words[index + 1]?.startSeconds ?? line.endSeconds;
  // Imports can overlap. Do not push another span or make that overlap larger
  // when clipping an edit to the lane's neighboring word boundaries.
  const minimum = Math.min(start, Math.max(line.startSeconds, Number.isFinite(previousEnd) ? previousEnd : start));
  const maximum = Math.max(end, Math.min(duration, line.endSeconds, Number.isFinite(nextStart) ? nextStart : end));
  if (type === 'move') {
    const offset = clamp(delta, minimum - start, maximum - end);
    return replaceWord(line, index, word, { startSeconds: start + offset, endSeconds: end + offset });
  }
  return replaceWord(line, index, word, resizeSpan(word, type, delta, minimum, maximum));
}

/** Move or trim one cue without shifting or trimming any other singer's cues. */
export function editWaveformTiming(line: LyricLine, edit: WaveformTimingEdit, secondsDelta: number, duration: number) {
  if (!validSpan(line) || !Number.isFinite(secondsDelta) || !Number.isFinite(duration) || duration <= 0) return line;
  const delta = Math.round(secondsDelta * 1000) / 1000;
  if (!delta) return line;
  if (edit.wordIndex !== undefined) return editWord(line, edit.wordIndex, edit.type, delta, duration);
  if (edit.type === 'move') return shiftLyricTimings([line], {}, new Set([line.id]), delta, duration).lines[0];

  const times = resizeSpan(line, edit.type, delta, 0, Math.max(line.endSeconds, duration));
  if (times.startSeconds === line.startSeconds && times.endSeconds === line.endSeconds) return line;
  // A trim scales the internal beat offsets around the unchanged edge. A
  // body drag above instead keeps the original word and gap lengths.
  const words = line.words.map(word => {
    const endLimit = Math.max(duration, word.endSeconds);
    return {
      ...word,
      startSeconds: Math.min(endLimit, mapCueTime(line, times, word.startSeconds)),
      endSeconds: Math.min(endLimit, mapCueTime(line, times, word.endSeconds)),
    };
  });
  return { ...line, ...times, words };
}
