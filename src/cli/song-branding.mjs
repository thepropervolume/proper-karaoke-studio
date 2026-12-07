/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export async function readSongBranding(file) {
  if (file === undefined) return {};
  const info = await stat(file);
  const error = message => Object.assign(new Error('Invalid branding file. ' + message), { exitCode: 78 });
  if (!info.isFile() || info.size > 64 * 1024) throw error('Use a JSON file up to 64 KiB.');
  const contents = await readFile(file, 'utf8');
  let value;
  try { value = JSON.parse(contents.replace(/^\uFEFF/, '')); }
  catch { throw error('Use a JSON object with paths to your branding assets.'); }
  const names = ['appearance', 'style', 'presentation', 'backdrop'];
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !names.includes(key) && key !== 'backgroundLoop')) {
    throw error('Supported keys are appearance, style, presentation, backdrop, and backgroundLoop.');
  }
  if (value.backgroundLoop !== undefined && typeof value.backgroundLoop !== 'boolean') throw error('Set backgroundLoop to true or false.');
  const result = { backgroundLoop: value.backgroundLoop };
  for (const name of names) {
    if (!Object.hasOwn(value, name)) continue;
    const asset = value[name];
    if (typeof asset !== 'string' || !asset.trim() || /[\x00-\x1f]/.test(asset)) throw error('Set ' + name + ' to an asset file path.');
    result[name] = path.resolve(path.dirname(file), asset);
  }
  return result;
}
