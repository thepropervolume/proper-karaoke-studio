/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { normalizeFlaggedCueIds } = require('../domain/alignment-review.ts');
const { planFlaggedLyricSync } = require('../domain/flagged-lyric-sync.ts');
const { runAlignmentRange } = require('./studio-operations.cjs');

function flaggedAlignmentInput(input) {
  const { cues, ids } = input ?? {};
  if (!Array.isArray(cues) || !cues.length || cues.length > 500 || !Array.isArray(ids) || ids.length > cues.length ||
      cues.some(cue => !cue || typeof cue.id !== 'string' || typeof cue.text !== 'string' || cue.text.length > 2000 || !Array.isArray(cue.words)) ||
      new Set(cues.map(cue => cue.id)).size !== cues.length || Buffer.byteLength(JSON.stringify(cues)) > 2_000_000) {
    throw new Error('Provide flagged cues from a lyric sheet with up to 500 cues and 2 MB of timing data.');
  }
  const flagged = new Set(normalizeFlaggedCueIds(ids, cues));
  if (!flagged.size) throw new Error('Mark at least one cue for AI Sync.');
  return { flagged, cues };
}

function prepareFlaggedAlignment({ cues, flagged }, duration, engine) {
  const { sections, issues } = planFlaggedLyricSync(cues, flagged, duration);
  // Apply the same per-clip limits as normal range alignment before upload approval.
  const jobs = [];
  for (const { startIndex, endIndex, startSeconds, endSeconds } of sections) {
    if (engine === 'qwen' && endSeconds - startSeconds > 300) {
      issues.push({ startIndex, endIndex, message: 'Qwen3 supports clips of up to five minutes. Sync this section in smaller parts.' });
      continue;
    }
    if (engine === 'singing-ctc' && endSeconds - startSeconds > 600) {
      issues.push({ startIndex, endIndex, message: 'Singing Aligner supports clips of up to ten minutes. Sync this section in smaller parts.' });
      continue;
    }
    jobs.push({ startIndex, endIndex, range: { startSeconds, endSeconds }, lyrics: cues.slice(startIndex, endIndex + 1).map(cue => cue.text) });
  }
  return { jobs, issues };
}

async function alignFlaggedSections({ jobs, issues }, request, ffmpegPath, align, progress, active, alignRange = runAlignmentRange) {
  const sections = [];
  const failures = [...issues];
  for (const [index, { startIndex, endIndex, range, lyrics }] of jobs.entries()) {
    if (!active()) return null;
    progress(`Synchronizing flagged section ${index + 1} of ${jobs.length}…`);
    try {
      // Crop before invoking the aligner. It receives the clip and only the flagged text.
      const result = await alignRange({ ...request, range, lyrics }, ffmpegPath, align);
      sections.push({ startIndex, endIndex, ...result });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (/cancel(?:ed|led)/i.test(message)) break;
      failures.push({ startIndex, endIndex, message });
    }
  }
  return { sections, issues: failures };
}

module.exports = { flaggedAlignmentInput, prepareFlaggedAlignment, alignFlaggedSections };
