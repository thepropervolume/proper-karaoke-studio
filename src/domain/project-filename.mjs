import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const projectSuffix = '.json.psj';
const legacySuffix = '.tpv.json';

export function defaultProjectFile(directory = process.cwd()) {
  const current = path.resolve(directory, 'studio' + projectSuffix);
  const previous = path.resolve(directory, 'studio' + legacySuffix);
  return !existsSync(current) && existsSync(previous) ? previous : current;
}

export function studioProjectFileName(file) {
  if (file.toLowerCase().endsWith(projectSuffix)) return file;
  return file.replace(/(?:\.tpv\.json|\.json|\.psj)$/i, '') + projectSuffix;
}

export function launchProjectFile(argv, directory = process.cwd()) {
  // Explicit CLI opens already verify the project and may use older custom filenames.
  const explicit = argv.find(value => value.startsWith('--studio-project='));
  const file = explicit?.slice('--studio-project='.length);
  if (file && path.isAbsolute(file) && !file.includes('\0')) return path.normalize(file);
  for (const argument of argv) {
    if (argument.startsWith('-') || argument.includes('\0')) continue;
    let candidate = argument;
    if (candidate.startsWith('file://')) {
      try { candidate = fileURLToPath(candidate); } catch { continue; }
    } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) continue;
    if (/\.(?:psj|tpv\.json)$/i.test(candidate)) return path.resolve(directory, candidate);
  }
  return null;
}
