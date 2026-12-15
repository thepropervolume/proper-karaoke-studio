import { useEffect, useState } from 'react';

function clock(value: number) {
  const seconds = Math.max(0, Math.ceil(value));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function ProcessingProgress({ label, value, compact = false }: { label: string; value?: number; compact?: boolean }) {
  const progress = typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
  const hint = progress === undefined ? label + '. Progress is unavailable for this step.'
    : label + ' · ' + Math.round(progress * 100) + '% reported for the current step.';
  return <span className={compact ? 'processing-progress compact' : 'processing-progress'} data-tip={hint}
    data-indeterminate={progress === undefined || undefined}
    tabIndex={compact ? undefined : 0} aria-label={hint}>
    <progress aria-label={label} max={1} value={progress} />
  </span>;
}

export function StemSeparationProgress({ job }: { job: StudioSeparationProgress & { started: number } }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <div className="stem-separation-progress">
    <ProcessingProgress label="Stem separation" value={job.progress} />
    <strong role="status">{job.message}</strong>
    <span className="muted" data-tip={job.remainingSeconds === undefined ? undefined : 'Estimated from the current step’s progress rate.'}>
      {job.remainingSeconds === undefined ? clock((now - job.started) / 1000) + ' elapsed' : '~' + clock(job.remainingSeconds) + ' left in this step'}
    </span>
  </div>;
}
