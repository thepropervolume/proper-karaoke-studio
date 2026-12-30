/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { exportFormats, type ExportFormat, type ExportProgress } from '../domain/export-formats';
import { ProcessingProgress } from './StemSeparationProgress';
import { StudioIcon } from './StudioIcon';
import './export-choices.css';

export function exportProgressLabel(step: ExportProgress) {
  return (step.total === 1 ? '' : (step.index + 1) + ' of ' + step.total + ' · ')
    + exportFormats[step.format].label + ' · ' + step.phase;
}

export function ExportChoices({ audio, lyrics, original, disabled, selected, select, run, progress, results }: {
  audio: boolean; lyrics: boolean; original: boolean; disabled: boolean;
  selected?: ExportFormat[]; select(formats: ExportFormat[]): void; run(formats: ExportFormat[]): void;
  progress?: ExportProgress; results: Partial<Record<ExportFormat, ExportProgress['state']>>;
}) {
  const unavailable: Partial<Record<ExportFormat, string>> = {};
  if (!audio) unavailable.mp4 = unavailable.tpvkit = unavailable.mp3g = 'Add an audio track first.';
  if (!lyrics) {
    unavailable.json = unavailable.lrc = unavailable.srt = unavailable.cdg = 'Add lyric cues first.';
    if (!original) unavailable.mp3g = 'Add lyric cues or original CD+G graphics first.';
  }
  const formats = (Object.keys(exportFormats) as ExportFormat[]).filter(item => item !== 'original-cdg' || original);
  const queue = (selected ?? formats.filter(item => !unavailable[item]).slice(0, 1)).filter(item => formats.includes(item) && !unavailable[item]);
  const action = queue.length === 1 ? 'Export ' + exportFormats[queue[0]].label + '…'
    : queue.length ? 'Export ' + queue.length + ' files…' : 'Select a format';
  const completed = Object.values(results).filter(value => value === 'complete').length;
  return <>
    <section className="inspector-section export-choices" aria-labelledby="export-formats-title">
      <h3 id="export-formats-title">Formats</h3>
      <div className="export-grid">
        {formats.map(item => {
          const choice = exportFormats[item];
          const position = queue.indexOf(item);
          return <label key={item} data-selected={position >= 0 || undefined} data-disabled={!!unavailable[item] || undefined}
            data-tip={unavailable[item] ?? choice.hint}>
            <input type="checkbox" disabled={disabled || !!unavailable[item]} checked={position >= 0}
              onChange={event => select(event.target.checked ? [...queue, item] : queue.filter(value => value !== item))} />
            <span>{choice.title}</span>
            {results[item] ? <small data-state={results[item]}>{results[item] === 'complete' ? 'Saved' : results[item] === 'failed' ? 'Failed' : '…'}</small>
              : queue.length > 1 && position >= 0 && <small aria-label={'Queue position ' + (position + 1)}>{position + 1}</small>}
          </label>;
        })}
      </div>
      <p className="muted">{queue.length > 1 ? 'Files go into one folder in the order you selected.' : 'Select several formats to export them together.'}</p>
    </section>
    <div className="export-controls">
      {progress ? <div className="export-progress">
        <div><span role="status">{exportProgressLabel(progress)}</span>
          {progress.fraction != null && <strong>{Math.round(progress.fraction * 100)}%</strong>}</div>
        <ProcessingProgress label={exportProgressLabel(progress)} value={progress.fraction} />
      </div> : completed > 0 && completed === Object.keys(results).length && <div className="export-progress">
        <div><span>{completed === 1 ? 'Export complete' : completed + ' files saved'}</span><strong>100%</strong></div>
        <ProcessingProgress label="Export complete" value={1} />
      </div>}
      <button type="button" className="primary" disabled={disabled || !queue.length} onClick={() => run(queue)}>
        <StudioIcon name="export" />{progress ? 'Exporting…' : action}
      </button>
    </div>
  </>;
}
