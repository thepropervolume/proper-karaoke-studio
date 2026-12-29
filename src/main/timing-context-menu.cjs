/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { Menu } = require('electron');

function timingContextMenu(window, context) {
  if (!window || window.isDestroyed()) return null;
  const timingField = context === 'field' || context === 'field-with-split';
  const cue = context?.kind === 'cue-line' ? context : null;
  const word = context?.kind === 'word';
  const split = context === 'field-with-split' || cue?.split === true;
  const splitLine = cue?.splitLine === true;
  const flag = cue?.flag === 'mark' || cue?.flag === 'clear' ? cue.flag : null;
  const sync = cue?.sync === true;
  if (!timingField && !cue && !word) return null;
  return new Promise(resolve => {
    const menu = Menu.buildFromTemplate([
      ...(word ? [
        { label: 'Edit Word…', click: () => resolve('edit-word') },
        { label: 'Delete Word', click: () => resolve('delete-word') },
      ] : []),
      ...(timingField ? [{ label: 'Set to Current Position', click: () => resolve('playhead') }] : []),
      ...(split ? [{ label: 'Split Line into Word Timings', click: () => resolve('split-words') }] : []),
      ...(splitLine ? [{ label: 'Split Line at Playhead', click: () => resolve('split-line') }] : []),
      ...(flag ? [{ label: flag === 'clear' ? 'Clear Flag' : 'Mark for AI Sync', click: () => resolve('toggle-flag') }] : []),
      ...(sync ? [
        { label: 'AI Sync This Cue', click: () => resolve('sync-cue') },
        ...(cue.selection === true ? [{ label: 'AI Sync Selected Cues', click: () => resolve('sync-selection') }] : []),
        { label: 'AI Sync from This Cue to End', click: () => resolve('sync-to-end') },
      ] : []),
      ...(cue ? [
        ...(split || splitLine || flag || sync ? [{ type: 'separator' }] : []),
        { label: 'Insert Line Before', click: () => resolve('insert-before') },
        { label: 'Insert Line After', click: () => resolve('insert-after') },
        ...(cue.mergePrevious === true ? [{ label: 'Merge with Previous Cue', click: () => resolve('merge-previous') }] : []),
        ...(cue.mergeNext === true ? [{ label: 'Merge with Next Cue', click: () => resolve('merge-next') }] : []),
        { label: 'Delete Line', click: () => resolve('delete-cue') },
      ] : []),
      ...(timingField || cue?.textEditing === true ? [
        { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ] : []),
    ]);
    menu.popup({ window, callback: () => setImmediate(() => resolve(null)) });
  });
}

module.exports = { timingContextMenu };
