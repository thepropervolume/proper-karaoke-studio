/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { alignmentLinesToReview, applyForcedAlignment } = require('../domain/forced-alignment.ts');
const { lyricWordTokens } = require('../domain/lyric-timing-text.ts');
const { probeAudio, runAlignmentRange } = require('./studio-operations.cjs');

const exec = promisify(execFile);
const frameSeconds = 0.04;
const sampleRate = 1000;
const maximumAudioSeconds = 3600;
const maximumRepairs = 6;
const lexical = value => /[\p{L}\p{N}]/u.test(value ?? '');

async function vocalActivity(audioPath, ffmpegPath) {
  const { stdout } = await exec(ffmpegPath, ['-v', 'error', '-nostdin', '-i', audioPath, '-map', '0:a:0',
    '-vn', '-t', String(maximumAudioSeconds), '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', 'pipe:1'],
  { encoding: 'buffer', maxBuffer: maximumAudioSeconds * sampleRate * 2 + 64_000, windowsHide: true, timeout: 120_000 });
  return activityFromPcm(stdout);
}

function activityFromPcm(pcm) {
  const samplesPerFrame = sampleRate * frameSeconds;
  const levels = [];
  for (let frame = 0; frame < pcm.length - 1; frame += samplesPerFrame * 2) {
    const limit = Math.min(frame + samplesPerFrame * 2, pcm.length - pcm.length % 2);
    let energy = 0;
    for (let offset = frame; offset < limit; offset += 2) energy += pcm.readInt16LE(offset) ** 2;
    levels.push(Math.sqrt(energy / ((limit - frame) / 2)));
  }
  const sorted = levels.slice().sort((a, b) => a - b);
  const quiet = sorted[Math.floor(sorted.length * 0.12)];
  const loud = sorted[Math.floor(sorted.length * 0.94)];
  // A nearly silent or continuously active source provides no usable evidence.
  if (!(loud >= 160 && loud > quiet * 5)) return null;
  const threshold = Math.max(48, loud * 0.09, quiet * 3);
  const count = [0];
  for (const level of levels) count.push(count.at(-1) + Number(level >= threshold));
  return { count, length: levels.length };
}

function quietFraction(activity, start, end) {
  if (!activity) return 0;
  const left = Math.max(0, Math.floor(start / frameSeconds));
  const right = Math.min(activity.length, Math.ceil(end / frameSeconds));
  return right > left ? 1 - (activity.count[right] - activity.count[left]) / (right - left) : 0;
}

function inspectCue(cue, activity, checkCollapsed = true) {
  const words = cue.words.filter(word => lexical(word.text));
  let cost = 0, weak = 0, collapsed = 0, stretched = false;
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    const duration = word.endSeconds - word.startSeconds;
    const quiet = quietFraction(activity, word.startSeconds, word.endSeconds);
    const gap = index ? word.startSeconds - words[index - 1].endSeconds : 0;
    // Combine speech evidence with timing shape. Brief consonants and genuine
    // sustained notes should not trigger a second pass on their own.
    if (duration >= 0.13 && quiet >= 0.75) weak++;
    if (duration < 0.04) collapsed++;
    if (words.length > 1 && (gap >= 1.1 || duration >= 2.5 && (!activity || quiet >= 0.35))) stretched = true;
    cost += Math.max(0, gap - 0.46) * 0.8 + Math.max(0, duration - 1.25) * 0.26;
    cost += Math.max(0, 0.055 - duration) * 6 + Math.max(0, quiet - 0.28) * Math.min(2.1, duration * 5);
  }
  const bodyQuiet = quietFraction(activity, cue.startSeconds, cue.endSeconds);
  const weakSpeech = !!activity && words.length > 1 && (weak >= Math.max(2, Math.ceil(words.length * 0.45))
    || (cue.endSeconds - cue.startSeconds >= 0.6 && bodyQuiet > 0.7));
  // An isolated short word is plausible. Several in one lyric line can pass
  // a whole-song quality check while still collapsing the local highlight.
  const collapsedTiming = checkCollapsed && collapsed >= Math.max(2, Math.ceil(words.length / 3));
  return { cost: cost / Math.max(1, words.length), suspect: stretched || weakSpeech || collapsedTiming };
}

function normalizeCue(cue) {
  if (!cue || typeof cue.text !== 'string' || cue.text.length > 2000) {
    throw new Error('Provide a usable lyric cue sheet for AI Sync.');
  }
  const { text, startSeconds, endSeconds } = cue;
  const words = Array.isArray(cue.words) ? cue.words : [];
  if (words.length > 2000) throw new Error('The lyric cue has too many word timings.');
  return { text, startSeconds, endSeconds, words: words.filter(word => word && typeof word.text === 'string'
    && Number.isFinite(word.startSeconds) && Number.isFinite(word.endSeconds) && word.startSeconds >= 0 && word.endSeconds > word.startSeconds) };
}

function scopeInput(cues, request, startIndex, endIndex) {
  if (!Array.isArray(cues) || !cues.length || cues.length > 500 || Buffer.byteLength(JSON.stringify(cues)) > 2_000_000) {
    throw new Error('AI Sync supports up to 500 lyric cues with a maximum of 2 MB of existing timing data.');
  }
  const first = startIndex ?? 0;
  const last = endIndex ?? cues.length - 1;
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first || last >= cues.length) {
    throw new Error('Choose a synchronization range within the current cue sheet.');
  }
  const sheet = cues.map(normalizeCue);
  if (Buffer.byteLength(JSON.stringify(sheet.map(cue => cue.text))) > 256 * 1024
    || sheet.slice(first, last + 1).some((cue, index) => request.lyrics[index] !== cue.text)
    || last - first + 1 !== request.lyrics.length) throw new Error('AI Sync needs the current lyric text for the selected cues.');
  return { sheet, first, last, scoped: startIndex !== undefined || endIndex !== undefined };
}

function cueClockValid(cue, duration) {
  return Number.isFinite(cue?.startSeconds) && Number.isFinite(cue?.endSeconds)
    && cue.startSeconds >= 0 && cue.endSeconds > cue.startSeconds && cue.endSeconds <= duration + 0.08;
}

function hasRealClock(sheet, duration) {
  // Freshly built cues have uniform, gapless placeholders and no word timings.
  const valid = sheet.filter(cue => cueClockValid(cue, duration));
  if (!valid.length) return false;
  const width = valid[0].endSeconds - valid[0].startSeconds;
  return valid.some((cue, index) => cue.words.length
    || Math.abs(cue.endSeconds - cue.startSeconds - width) > 0.08
    || (index > 0 && Math.abs(cue.startSeconds - valid[index - 1].endSeconds) > 0.12));
}

function inferredRange(sheet, first, last, duration, activity, playheadSeconds) {
  if (!hasRealClock(sheet, duration)) return null;
  const before = sheet[first - 1];
  const after = sheet[last + 1];
  if ((before && !cueClockValid(before, duration)) || (after && !cueClockValid(after, duration))) return null;
  // Misplaced words can match later vocals. Don't anchor at a plausible cue
  // immediately after a neighboring cue shows that the clock slipped.
  const nearbyAnchors = [...sheet.slice(Math.max(0, first - 3), first), ...sheet.slice(last + 1, last + 4)];
  // Saved timings may include deliberate short syllables.
  if (nearbyAnchors.some(cue => cue.words.length && inspectCue(cue, activity, false).suspect)) return null;
  let startSeconds = before ? Math.max(0, before.endSeconds - 0.04) : 0;
  const endSeconds = after ? Math.min(duration, after.startSeconds + 0.04) : duration;
  // A playhead before the selected cue can trim an interlude, but never cut into
  // the first word of a line that contains the playhead.
  const firstCue = sheet[first];
  if (Number.isFinite(playheadSeconds) && cueClockValid(firstCue, duration)
    && playheadSeconds > startSeconds && playheadSeconds < firstCue.startSeconds && firstCue.startSeconds - playheadSeconds <= 2) {
    startSeconds = playheadSeconds;
  }
  return endSeconds - startSeconds >= 0.1 ? { startSeconds, endSeconds } : null;
}

function alignLines(cues, result) {
  // Score the model's lexical timings before the editor reapplies any stored
  // syllables or imported word boundaries. Remapping can hide collapsed words.
  return applyForcedAlignment(cues.map(cue => ({ ...cue, words: [] })), result.words, result.duration);
}

function wordSpans(cues, words) {
  let position = 0;
  return cues.map(cue => {
    const start = position;
    position += lyricWordTokens(cue.text).length;
    return words.slice(start, position);
  });
}

function driftGroups(scores) {
  const groups = [];
  for (const [index, score] of scores.entries()) {
    if (!score.suspect) continue;
    const previous = groups.at(-1);
    if (previous && index - previous.last <= 2) previous.last = index;
    else groups.push({ first: index, last: index });
  }
  const bySeverity = (left, right) => severity(right) - severity(left);
  const severity = ({ first, last }) => scores.slice(first, last + 1)
    .reduce((score, cue) => score + cue.cost + Number(cue.suspect), 0);
  return groups.sort(bySeverity).slice(0, maximumRepairs).sort((left, right) => left.first - right.first);
}

function chooseRepair(before, after, activity) {
  const baseline = before.map(cue => inspectCue(cue, activity));
  const retry = after.map(cue => inspectCue(cue, activity));
  const improvement = baseline.reduce((sum, score, index) => sum + score.cost - retry[index].cost, 0);
  // With no clear acoustic gain, keep the first pass and report the cue.
  return improvement >= 0.16
    && !retry.some((score, index) => !baseline[index].suspect && score.suspect)
    && retry.filter(score => score.suspect).length <= baseline.filter(score => score.suspect).length;
}

async function alignSmart({
  request, cues, startIndex, endIndex, playheadSeconds, ffmpegPath, align, progress = () => {},
  isolatedVocal = false, allowRepairs = true, analyze = vocalActivity, probe = probeAudio, alignRange = runAlignmentRange,
}) {
  const { sheet, first, last, scoped } = scopeInput(cues, request, startIndex, endIndex);
  const selected = sheet.slice(first, last + 1);
  const activityTask = isolatedVocal && allowRepairs
    ? Promise.resolve().then(() => analyze(request.audioPath, ffmpegPath)).catch(() => null) : Promise.resolve(null);
  const rangeAlign = (lyrics, range) => alignRange({ ...request, lyrics, range }, ffmpegPath, align);
  let result, activity, scopeWindow;
  if (scoped) {
    progress('Finding audio boundaries for the selected lyrics…');
    const duration = await probe(request.audioPath, ffmpegPath);
    activity = await activityTask;
    const range = inferredRange(sheet, first, last, duration, activity, playheadSeconds);
    if (!range && !allowRepairs) {
      throw new Error('Sync this song first or choose a manual audio range so only the intended portion is uploaded.');
    }
    if (range) {
      scopeWindow = range;
      progress('Synchronizing the selected lyrics…');
      result = await rangeAlign(request.lyrics, range);
    } else {
      progress('Locating the selected lyrics in the recording…');
      const populated = sheet.map((cue, index) => ({ ...cue, index })).filter(cue => cue.text.trim());
      const whole = await align({ ...request, lyrics: populated.map(cue => cue.text) });
      const wholeTiming = alignLines(sheet, whole);
      scopeWindow = { startSeconds: wholeTiming[first - 1]?.endSeconds ?? 0, endSeconds: wholeTiming[last + 1]?.startSeconds ?? whole.duration };
      result = { ...whole, words: wordSpans(sheet, whole.words).slice(first, last + 1).flat(),
        reviewLineIndexes: (whole.reviewLineIndexes ?? []).map(index => populated[index]?.index)
          .filter(index => index >= first && index <= last).map(index => index - first) };
    }
  } else {
    result = await align(request);
    activity = await activityTask;
  }
  const timed = alignLines(selected, result);
  const originalReview = new Set(result.reviewLineIndexes ?? []);
  const repaired = new Set();
  const current = wordSpans(selected, result.words);

  if (allowRepairs) {
    const scores = timed.map((cue, index) => {
      const score = inspectCue(cue, activity);
      return { ...score, suspect: score.suspect || originalReview.has(index) };
    });
    const groups = driftGroups(scores);
    if (groups.length) progress('Checking likely timing drift in ' + groups.length + (groups.length === 1 ? ' section…' : ' sections…'));
    for (const [index, group] of groups.entries()) {
      // Neighboring lyrics help disambiguate a repetition while the existing
      // context timings bound the replacement.
      const a = Math.max(0, group.first - 1);
      const b = Math.min(timed.length - 1, group.last + 1);
      const lower = timed[a - 1]?.endSeconds ?? scopeWindow?.startSeconds ?? 0;
      const upper = timed[b + 1]?.startSeconds ?? scopeWindow?.endSeconds ?? result.duration;
      const startSeconds = Math.max(0, lower - 0.04);
      const endSeconds = Math.min(upper + 0.04, result.duration);
      const length = endSeconds - startSeconds;
      if (!(length >= 0.5 && length <= 70) || a === 0 && b === timed.length - 1 && !scoped) continue;
      const local = selected.slice(a, b + 1);
      progress('Rechecking lyric timings in section ' + (index + 1) + ' of ' + groups.length + '…');
      try {
        const retry = await rangeAlign(local.map(cue => cue.text), { startSeconds, endSeconds });
        const start = group.first - a;
        const stop = group.last - a + 1;
        // The retry includes neighboring lyrics for context. Only uncertainty
        // in the lines we would replace should veto the replacement.
        if (retry.reviewLineIndexes?.some(line => line >= start && line < stop)) continue;
        const replacement = alignLines(local, retry).slice(start, stop);
        const precedingEnd = timed[group.first - 1]?.endSeconds ?? lower;
        const followingStart = timed[group.last + 1]?.startSeconds ?? upper;
        if (replacement[0].startSeconds < precedingEnd - 0.05 || replacement.at(-1).endSeconds > followingStart + 0.05
          || !chooseRepair(timed.slice(group.first, group.last + 1), replacement, activity)) continue;
        const chunks = wordSpans(local, retry.words).slice(start, stop);
        for (const [offset, words] of chunks.entries()) {
          const line = group.first + offset;
          if (scores[line].suspect || Math.abs(timed[line].startSeconds - replacement[offset].startSeconds) >= 0.12) repaired.add(line);
          current[line] = words;
          timed[line] = replacement[offset];
          originalReview.delete(line);
        }
      } catch (error) {
        // A failed recovery attempt never discards a valid first pass.
        if (/cancel(?:ed|led)/i.test(error.message)) throw error;
      }
    }
  }
  timed.forEach((cue, index) => { if (inspectCue(cue, activity).suspect) originalReview.add(index); });
  if (scoped && hasRealClock(sheet, result.duration)) {
    const before = sheet[first - 1];
    const after = sheet[last + 1];
    if (before && before.endSeconds > timed[0].startSeconds + 0.12) originalReview.add(0);
    if (after && after.startSeconds < timed.at(-1).endSeconds - 0.12) originalReview.add(timed.length - 1);
  }
  return { ...result, words: current.flat(), repairedLineCount: repaired.size,
    reviewLineIndexes: alignmentLinesToReview(timed, [...originalReview]) };
}

module.exports = { alignSmart, activityFromPcm };
