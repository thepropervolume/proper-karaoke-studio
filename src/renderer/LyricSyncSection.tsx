import { useState } from 'react';
import type { LyricLine } from '../domain/project';

export type LyricSyncSectionValue = { first: number; last: number; startSeconds: number; endSeconds: number };

export function LyricSyncSection({ lines, selectedCueId, duration, playhead, disabled, onSync, onClose }: {
  lines: readonly LyricLine[];
  selectedCueId?: string;
  duration: number;
  playhead(): number;
  disabled: boolean;
  onSync(section: LyricSyncSectionValue): void;
  onClose(): void;
}) {
  const [value, setValue] = useState<LyricSyncSectionValue>(() => {
    const first = Math.max(0, lines.findIndex(line => line.id === selectedCueId));
    const last = Math.min(first + 5, lines.length - 1);
    return {
      first: first + 1, last: last + 1,
      startSeconds: Math.max(0, Math.round((lines[first].startSeconds - 1) * 1000) / 1000),
      endSeconds: Math.min(duration, Math.round((lines[last].endSeconds + 1) * 1000) / 1000),
    };
  });
  const set = (key: keyof LyricSyncSectionValue, next: number) => setValue(current => ({ ...current, [key]: next }));
  const valid = Number.isInteger(value.first) && Number.isInteger(value.last)
    && value.first >= 1 && value.last >= value.first && value.last <= lines.length
    && value.startSeconds >= 0 && value.endSeconds <= duration && value.endSeconds - value.startSeconds >= .25;
  return <form className="stack shift-timings" id="lyric-sync-section" onSubmit={event => {
    event.preventDefault();
    if (!disabled && valid) onSync(value);
  }}>
    <div className="row">
      {(['first', 'last'] as const).map(key => <label key={key} className="field-label grow">
        {key === 'first' ? 'First cue' : 'Last cue'}
        <input type="number" min={1} max={lines.length} step={1} required disabled={disabled}
          value={Number.isFinite(value[key]) ? value[key] : ''} onChange={event => set(key, event.target.valueAsNumber)} />
      </label>)}
    </div>
    {(['startSeconds', 'endSeconds'] as const).map(key => <div key={key} className="row">
      <label className="field-label grow">
        {key === 'startSeconds' ? 'Audio start (seconds)' : 'Audio end (seconds)'}
        <input type="number" min={0} max={duration} step="any" required disabled={disabled}
          value={Number.isFinite(value[key]) ? value[key] : ''} onChange={event => set(key, event.target.valueAsNumber)} />
      </label>
      <button type="button" disabled={disabled} aria-label={key === 'startSeconds' ? 'Set audio start to playhead' : 'Set audio end to playhead'}
        onClick={() => set(key, Math.min(duration, Math.max(0, playhead())))}>Use Playhead</button>
    </div>)}
    <small className="muted">Set the audio bounds around the selected lyrics. Other cues keep their timing.</small>
    <div className="toolbar">
      <button type="submit" className="primary" disabled={disabled || !valid}>Sync Selected Cues</button>
      <button type="button" disabled={disabled} onClick={onClose}>Close</button>
    </div>
  </form>;
}
