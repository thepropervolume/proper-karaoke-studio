/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const fs = require('node:fs/promises');
const path = require('node:path');
const { probeAudio } = require('./studio-operations.cjs');

const separationFolder = /^tpv-(?:separated|mvsep|dango|gaudio)-[A-Za-z0-9]{6}$/;
const maxDirectoryEntries = 128;
const maxDurationProbes = 12;
const durationTolerance = 0.25;
const sameLocation = (first, second) => process.platform === 'win32'
  ? first.toLowerCase() === second.toLowerCase() : first === second;

async function localEntry(file, type) {
  const info = await fs.lstat(file).catch(() => null);
  if (!info || !(type === 'directory' ? info.isDirectory() : info.isFile())) return null;
  const actual = await fs.realpath(file).catch(() => null);
  return actual && sameLocation(file, actual) ? info : null;
}

async function leadCandidate(directory, source) {
  const file = path.join(directory, 'Lead Vocals.wav');
  if (sameLocation(source, file)) return null;
  const info = await localEntry(file, 'file');
  return info?.size ? { file, modified: info.mtimeMs } : null;
}

/** The caller supplies the trusted saved project and already selected source audio. */
async function findProjectLeadAudio(projectFile, fallbackAudioPath, ffmpegPath, { probe = probeAudio } = {}) {
  if (typeof projectFile !== 'string' || !path.isAbsolute(projectFile) ||
      typeof fallbackAudioPath !== 'string' || !path.isAbsolute(fallbackAudioPath)) return null;

  const parent = await fs.realpath(path.dirname(projectFile)).catch(() => null);
  if (!parent) return null;
  const basename = path.basename(projectFile);
  if (!await localEntry(path.join(parent, basename), 'file')) return null;
  const stemRoot = path.join(parent, basename + '.stems');
  if (!await localEntry(stemRoot, 'directory')) return null;
  const source = await fs.realpath(fallbackAudioPath).catch(() => null);
  if (!source) return null;

  const candidates = [];
  const direct = await leadCandidate(stemRoot, source);
  if (direct) candidates.push(direct);
  try {
    const entries = await fs.opendir(stemRoot);
    let visited = 0;
    for await (const entry of entries) {
      if (++visited > maxDirectoryEntries) return null;
      if (!entry.isDirectory() || !separationFolder.test(entry.name)) continue;
      const directory = path.join(stemRoot, entry.name);
      if (!await localEntry(directory, 'directory')) continue;
      const candidate = await leadCandidate(directory, source);
      if (candidate) candidates.push(candidate);
    }
  } catch { return null; }
  if (!candidates.length) return null;

  const duration = await probe(fallbackAudioPath, ffmpegPath).catch(() => null);
  if (!Number.isFinite(duration) || duration <= 0) return null;
  // Legacy stem folders have no source identity. Require a regular exact-role
  // file from this project and a compatible duration before reusing a take.
  candidates.sort((first, second) => second.modified - first.modified || first.file.localeCompare(second.file, 'en'));
  for (const { file } of candidates.slice(0, maxDurationProbes)) {
    const before = await localEntry(file, 'file');
    if (!before?.size) continue;
    const candidateDuration = await probe(file, ffmpegPath).catch(() => null);
    if (!Number.isFinite(candidateDuration) || candidateDuration <= 0 || Math.abs(candidateDuration - duration) > durationTolerance) continue;
    const after = await localEntry(file, 'file');
    if (after && before.dev === after.dev && before.ino === after.ino && before.size === after.size && before.mtimeMs === after.mtimeMs) return file;
  }
  return null;
}

module.exports = { findProjectLeadAudio };
