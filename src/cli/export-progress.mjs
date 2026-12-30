/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
// Keep stderr readable over a long render. Only emit a line when the
// displayed bar or the current operation changes.
export function exportProgress(report) {
  if (!report) return undefined;
  let last = '';
  return (phase, fraction) => {
    const filled = Number.isFinite(fraction) ? Math.min(20, Math.max(0, Math.floor(fraction * 20))) : null;
    const message = phase + (filled == null ? '' : ' [' + '#'.repeat(filled) + '-'.repeat(20 - filled) + '] ' + filled * 5 + '%');
    if (last !== message) report(message);
    last = message;
  };
}
