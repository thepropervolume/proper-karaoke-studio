/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useRef, useState } from 'react';
import type { LyricLine } from '../domain/project';
import type { LyricHit } from '../domain/lyric-search';
import SearchWorker from './lyric-search.worker?worker&inline';
import { StudioIcon } from './StudioIcon';

type Props = {
  lines: readonly LyricLine[];
  disabled: boolean;
  focusRequest: number;
  close(): void;
  jump(hit: LyricHit): void;
  replace(hits: LyricHit[], text: string): void;
};

export function LyricSearch({ lines, disabled, focusRequest, close, jump, replace }: Props) {
  const [pattern, setPattern] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [results, setResults] = useState<{ lines: readonly LyricLine[]; key: string; hits: LyricHit[]; error?: string }>();
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const previousQuery = useRef('');
  const afterReplace = useRef<number | null>(null);
  const jumpRef = useRef(jump);
  jumpRef.current = jump;
  const key = JSON.stringify([pattern, regex, caseSensitive]);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, [focusRequest]);
  useEffect(() => {
    if (!pattern) { previousQuery.current = ''; return; }
    if (disabled) return;
    const worker = new SearchWorker();
    const timer = window.setTimeout(() => worker.postMessage({ lines, query: { pattern, regex, caseSensitive } }), 100);
    const timeout = window.setTimeout(() => finish([], 'Search timed out. Try a simpler expression.'), 2000);
    function cancel() {
      clearTimeout(timer);
      clearTimeout(timeout);
      worker.terminate();
    }
    function finish(hits: LyricHit[], error?: string) {
      cancel();
      setResults({ key, lines, hits, error });
      const changed = key !== previousQuery.current;
      previousQuery.current = key;
      const requested = afterReplace.current;
      afterReplace.current = null;
      if (changed || requested !== null) {
        const selected = (requested ?? 0) % (hits.length || 1);
        setIndex(selected);
        if (hits[selected]) jumpRef.current(hits[selected]);
      } else setIndex(current => Math.min(current, Math.max(0, hits.length - 1)));
    }
    worker.onmessage = ({ data }) => finish(data.hits ?? [], data.error);
    worker.onerror = () => finish([], 'Could not search the cue sheet.');
    return cancel;
  }, [lines, key, pattern, regex, caseSensitive, disabled]);

  const result = results?.key === key && results.lines === lines ? results : undefined;
  const hits = result?.hits ?? [];
  const hit = hits[index];
  const line = hit && lines[hit.cue - 1];
  const step = (direction: number) => {
    if (!hits.length || disabled) return;
    const next = (index + hits.length + direction) % hits.length;
    setIndex(next);
    jump(hits[next]);
  };
  const apply = (all: boolean) => {
    if (!hit || disabled) return;
    afterReplace.current = all ? 0 : index;
    replace(all ? hits : [hit], replacement);
  };
  return <section className="lyric-search" role="search" aria-label="Find and replace lyrics"
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }}>
    <div className="lyric-search-row">
      <input ref={input} type="text" aria-label="Find lyrics" placeholder="Find lyrics" value={pattern} disabled={disabled}
        onChange={event => setPattern(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          step(event.shiftKey ? -1 : 1);
        }} />
      <button type="button" aria-label="Previous match" disabled={!hit || disabled} onClick={() => step(-1)} data-tip="Previous match (Shift+Enter)">↑</button>
      <button type="button" aria-label="Next match" disabled={!hit || disabled} onClick={() => step(1)} data-tip="Next match (Enter)">↓</button>
      <button type="button" aria-label="Close search" onClick={close} data-tip="Close search (Escape)"><StudioIcon name="close" /></button>
    </div>
    <div className="lyric-search-options">
      <button type="button" disabled={disabled} aria-label="Match case" data-tip="Match case" aria-pressed={caseSensitive}
        onClick={() => setCaseSensitive(value => !value)}>Aa</button>
      <button type="button" disabled={disabled} aria-label="Regular expression" data-tip="Use a regular expression" aria-pressed={regex}
        onClick={() => setRegex(value => !value)}>.*</button>
      <button type="button" disabled={disabled} aria-expanded={showReplace} onClick={() => setShowReplace(value => !value)}>Replace…</button>
      <small className="muted" role="status">{pattern && !result ? 'Searching…' : hit ? (index + 1) + ' / ' + hits.length
        : pattern && !result?.error ? 'No matches' : ''}</small>
    </div>
    {result?.error && <small role="alert">{result.error}</small>}
    {hit && line && <button type="button" className="lyric-search-hit" onClick={() => jump(hit)} disabled={disabled}
      data-tip="Jump to the matching lyric">
      <strong>Line {hit.cue}</strong>{' '}{hit.index > 18 && '…'}{line.text.slice(Math.max(0, hit.index - 18), hit.index)}
      <mark>{hit.text || '│'}</mark>{line.text.slice(hit.index + hit.text.length)}
    </button>}
    {showReplace && <div className="lyric-search-row">
      <input type="text" aria-label="Replace with" placeholder={regex ? 'Replace with · $1 for group' : 'Replace with'}
        value={replacement} disabled={disabled} onChange={event => setReplacement(event.target.value)} />
      <button type="button" disabled={!hit || disabled} onClick={() => apply(false)}>Replace</button>
      <button type="button" disabled={!hit || disabled} onClick={() => apply(true)}>Replace All</button>
    </div>}
  </section>;
}
