/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { StudioRole } from './project';

type AlignmentStem = { role: StudioRole; name?: string; path?: string };
const vocalLabel = /^(?:(?:lead|main|solo|isolated) )?vocals?$/i;
const leadLabel = /^(?:lead|main) vocals?$/i;

function matchesVocalLabel(value: string, label: RegExp): boolean {
  const name = (value.split(/[\\/]/).at(-1) ?? '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return label.test(name) || [...name.matchAll(/\(([^()]+)\)/g)].some(([, part]) => label.test(part.trim()));
}

/** A role alone is insufficient. Older projects could label a full mix as lead. */
export function isIsolatedAlignmentStem(stem: AlignmentStem): boolean {
  if (stem.role === 'backing' || stem.role === 'instrumental') return false;
  const path = stem.path ?? '';
  return matchesVocalLabel(stem.name ?? '', vocalLabel) || matchesVocalLabel(path, vocalLabel)
    || stem.role === 'lead' && path.split(/[\\/]/).slice(0, -1).some(part =>
      /\.stems$/i.test(part) || /^tpv-(?:separated|dango|mvsep|gaudio)-/i.test(part));
}

export function chooseAlignmentStem<T extends AlignmentStem & { id: string }>(stems: readonly T[], explicitId?: string): T | undefined {
  return stems.find(stem => stem.id === explicitId)
    ?? stems.find(stem => isIsolatedAlignmentStem(stem)
      && (matchesVocalLabel(stem.name ?? '', leadLabel) || matchesVocalLabel(stem.path ?? '', leadLabel)))
    ?? stems.find(isIsolatedAlignmentStem)
    ?? stems.find(stem => stem.role === 'lead')
    ?? stems.find(stem => stem.role === 'other')
    ?? stems.find(stem => stem.role === 'backing')
    ?? stems[0];
}
