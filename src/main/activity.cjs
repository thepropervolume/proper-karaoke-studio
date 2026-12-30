/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const fs = require('node:fs');
const path = require('node:path');

// The activity journal accepts operation labels, never IPC payloads, URLs,
// lyrics, paths, command arguments, credentials or raw provider diagnostics.
const filename = directory => path.join(directory, 'activity.jsonl');
const maxBytes = 256 * 1024;
function entry(value) {
  if (!value || !['Desktop', 'CLI'].includes(value.source) || !['info', 'success', 'error'].includes(value.level)
    || typeof value.operation !== 'string' || !/^[a-zA-Z0-9 +()._-]{1,64}$/.test(value.operation)
    || typeof value.time !== 'string' || !Number.isFinite(Date.parse(value.time))) return null;
  return { time: value.time, source: value.source, operation: value.operation, level: value.level };
}
function readActivity(directory, limit = 500) {
  const file = filename(directory);
  try {
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.size > maxBytes * 2) return [];
    return fs.readFileSync(file, 'utf8').trim().split('\n').slice(-limit).flatMap(line => {
      try { return entry(JSON.parse(line)) || []; } catch { return []; }
    });
  } catch { return []; }
}
function recordActivity(directory, source, operation, level = 'info') {
  const item = entry({ time: new Date().toISOString(), source, operation, level });
  if (!item) return;
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const file = filename(directory);
    const info = fs.lstatSync(file, { throwIfNoEntry: false });
    if (info && !info.isFile()) return;
    if (info?.size >= maxBytes) fs.renameSync(file, file + '.previous');
    fs.appendFileSync(file, JSON.stringify(item) + '\n', { mode: 0o600 });
  } catch { /* A logging failure must never change the outcome of an operation. */ }
}
function shouldNotify(mode, result) {
  return mode === 'all' || mode === 'errors' && result === 'error';
}
module.exports = { readActivity, recordActivity, shouldNotify };
