import type { SongMetadata } from '../domain/song-metadata';

export function SongDetails({ value, onChange, disabled }: {
  value: SongMetadata; onChange(value: SongMetadata): void; disabled: boolean;
}) {
  const text = (key: Exclude<keyof SongMetadata, 'bpm'>, label: string, limit: number, placeholder: string) =>
    <label className="field-label">{label}<input data-history-edit maxLength={limit} placeholder={placeholder}
      value={value[key] ?? ''} disabled={disabled}
      onChange={event => onChange({ ...value, [key]: event.target.value || undefined })} /></label>;
  const summary = [value.bpm && value.bpm + ' BPM', value.key].filter(Boolean).join(' · ');
  return <details className="workspace-details song-details">
    <summary>Song details {summary && <span className="summary-pill">{summary}</span>}</summary>
    <div className="presentation-fields">
      <label className="field-label">Tempo (BPM)<input data-history-edit type="number" min="0.01" max="999" step="any"
        placeholder="120" value={value.bpm ?? ''} disabled={disabled}
        onChange={event => onChange({ ...value, bpm: event.target.value ? Number(event.target.value) : undefined })} /></label>
      {text('key', 'Key', 24, 'F♯ minor')}
      {text('djCode', 'DJ code', 64, 'TPV')}
      {text('trackNumber', 'Track number', 32, '001')}
      {text('studio', 'Studio or producer', 160, 'The Proper Volume')}
    </div>
    <p className="muted">Included in supported exports. Show tempo and key in Appearance → Title Screens.</p>
  </details>;
}
