/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { LyricFormatOptions } from '../domain/lyric-format';
import { preferenceError } from './PreferencesDialog';

type Props = {
  artist: string;
  title: string;
  format: LyricFormatOptions;
  disabled: boolean;
  hasDraft: boolean;
  hasCues: boolean;
  changeArtist(value: string): void;
  changeTitle(value: string): void;
  apply(candidate: StudioLyricLookupCandidate): void;
};

function candidateLabel(candidate: StudioLyricLookupCandidate) {
  const { artist, track, album, source, duration } = candidate;
  const rounded = duration ? Math.round(duration) : 0;
  const length = rounded ? Math.floor(rounded / 60) + ':' + String(rounded % 60).padStart(2, '0') : '';
  return [artist + ' – ' + track, album, length, source].filter(Boolean).join(' · ');
}

export function LyricLookup({ artist, title, format, disabled, hasDraft, hasCues, changeArtist, changeTitle, apply }: Props) {
  const active = useRef('');
  const [phase, setPhase] = useState<'finding' | 'formatting' | ''>('');
  const [result, setResult] = useState<StudioLyricLookup | null>(null);
  const [selection, setSelection] = useState('');
  const [error, setError] = useState('');
  const waiting = Boolean(phase);
  const candidate = selection === '' ? undefined : result?.candidates[Number(selection)];

  useEffect(() => {
    const stop = window.studio.onLyricLookupProgress(({ job, phase }) => {
      if (active.current === job) setPhase(phase);
    });
    return stop;
  }, []);

  useEffect(() => {
    // Metadata can also change in the song preview. An old result belongs to the old lookup.
    setPhase('');
    setResult(null);
    setSelection('');
    setError('');
    return () => {
      const job = active.current;
      active.current = '';
      if (job) void window.studio.cancelLyricLookup(job).catch(() => {});
    };
  }, [artist, title]);

  function cancel() {
    const job = active.current;
    active.current = '';
    setPhase('');
    if (job) void window.studio.cancelLyricLookup(job).catch(() => {});
  }

  async function fetchLyrics(event: FormEvent) {
    event.preventDefault();
    if (disabled || active.current || !artist.trim() || !title.trim()) return;
    const job = crypto.randomUUID();
    active.current = job;
    setPhase('finding');
    setError('');
    setResult(null);
    setSelection('');
    try {
      const response = await window.studio.lookupLyrics({ job, artist, title, format });
      if (job !== active.current || !response) return;
      setResult(response);
      if (response.candidates.length === 1) setSelection('0');
    } catch (cause) {
      if (job === active.current) setError(preferenceError(cause));
    } finally {
      if (job === active.current) {
        active.current = '';
        setPhase('');
      }
    }
  }

  return <section className="lyric-lookup stack" aria-label="Find Lyrics">
    <form className="stack" onSubmit={event => void fetchLyrics(event)}>
      <div className="lyric-lookup-fields">
        <label className="field-label">Artist
          <input aria-label="Artist for lyric lookup" value={artist} maxLength={300} onChange={event => changeArtist(event.target.value)} disabled={waiting || disabled} required />
        </label>
        <label className="field-label">Song Title
          <input aria-label="Song title for lyric lookup" value={title} maxLength={300} onChange={event => changeTitle(event.target.value)} disabled={waiting || disabled} required />
        </label>
      </div>
      <div className="toolbar">
        <button type="submit" className="primary" disabled={waiting || disabled || !artist.trim() || !title.trim()}>Fetch &amp; Format Lyrics</button>
        {waiting && <button type="button" onClick={cancel}>Cancel</button>}
      </div>
    </form>
    {waiting && <small role="status" className="muted">{phase === 'finding' ? 'Finding lyrics…' : 'Formatting lyrics…'}</small>}
    {error && <small role="alert" className="error">{error}</small>}
    {result && <div className="lyric-lookup-result stack">
      {result.candidates.length > 1 && <label className="field-label">Lyric Version
        <select value={selection} onChange={event => setSelection(event.target.value)}>
          <option value="" disabled>Choose a version</option>
          {result.candidates.map((entry, index) => <option value={index} key={index}>{candidateLabel(entry)}</option>)}
        </select>
      </label>}
      {result.editionCount > 1 && <small className="muted">ktools found {result.editionCount} versions for one source and selected its best match. Check the lyrics against your recording.</small>}
      {candidate && <>
        {result.candidates.length === 1 && <small className="muted">{candidateLabel(candidate)}</small>}
        <pre className="lyric-lookup-preview" aria-label="Lyric draft preview">{candidate.text.split(/\r?\n/).slice(0, 4).join('\n').slice(0, 400)}</pre>
        {!candidate.formatted && <small role="status" className="muted">The formatter could not finish. Use the original text or fetch again.</small>}
        {hasDraft && <small className="muted">Using this result replaces the current draft.</small>}
        {hasCues && <small className="muted">Your timed cues stay in place until you build new cues.</small>}
      </>}
      <div className="toolbar">
        <button type="button" className="primary" disabled={!candidate || disabled} onClick={() => {
          if (!candidate) return;
          apply(candidate);
          setResult(null);
        }}>{candidate && !candidate.formatted ? 'Use Unformatted' : 'Use This Draft'}</button>
        <button type="button" onClick={() => setResult(null)}>{hasDraft ? 'Keep Current Draft' : 'Dismiss'}</button>
      </div>
    </div>}
  </section>;
}
