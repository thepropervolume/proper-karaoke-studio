/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from './project';

export type LyricSyncSelection = { startIndex: number; endIndex: number; playheadSeconds?: number };
export type LyricSyncRepair = Partial<LyricSyncSelection> & {
  cues: (Pick<LyricLine, 'text' | 'startSeconds' | 'endSeconds'> & Partial<Pick<LyricLine, 'words'>>)[];
  isolatedVocal?: boolean;
  discoverLeadForProject?: string;
};

export function contiguousCueSelection(lines: readonly LyricLine[], ids: ReadonlySet<string>, current: number): LyricSyncSelection | null {
  const indexes = lines.flatMap(({ id }, index) => ids.has(id) ? [index] : []);
  if (!indexes.length) return current >= 0 && current < lines.length ? { startIndex: current, endIndex: current } : null;
  const startIndex = indexes[0], endIndex = indexes.at(-1)!;
  return endIndex - startIndex + 1 === indexes.length ? { startIndex, endIndex } : null;
}

/** The active cue still belongs to the section when playback is midway through it. */
export function cueFromPlayhead(lines: readonly LyricLine[], seconds: number): number {
  const active = lines.findIndex(line => line.startSeconds <= seconds && seconds < line.endSeconds);
  return active < 0 ? lines.findIndex(line => line.startSeconds >= seconds) : active;
}
