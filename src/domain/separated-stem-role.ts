/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { StudioRole } from './project';

const instrumentalComponent = /^(bass|drums|guitar|other|piano)$/i;

function roleFromLabel(label: string): StudioRole {
  if (/\b(no vocals|instrumental|accompaniment)\b/i.test(label)) return 'instrumental';
  if (/\b(backing|background|low vocals)\b/i.test(label)) return 'backing';
  return /\b(lead|vocals?)\b/i.test(label) ? 'lead' : 'other';
}

export function separatedStemRole(file: string, adapter?: string): StudioRole {
  const name = (file.split(/[\\/]/).at(-1) ?? '').replace(/\.[^.]+$/, '').replace(/[ _-]+/g, ' ').trim();
  if ((adapter === 'demucs' || adapter === 'mvsep') && instrumentalComponent.test(name)) return 'instrumental';
  // Audio Separator puts its result label in parentheses before the model name.
  // Prefer it when the song or model name also contains terms like “vocals”.
  const labels = [...name.matchAll(/\(([^()]+)\)/g)].reverse();
  const stem = labels.find(([, label]) => instrumentalComponent.test(label)
    || /^(instrumental|accompaniment|((no|main|lead|backing|background|low) )?vocals?)$/i.test(label));
  if (stem) return instrumentalComponent.test(stem[1]) ? 'instrumental' : roleFromLabel(stem[1]);
  return roleFromLabel(name);
}
