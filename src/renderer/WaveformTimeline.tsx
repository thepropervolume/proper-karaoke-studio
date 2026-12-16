import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { LyricLine, StudioStem } from '../domain/project';
import { defaultLyricStyle } from '../domain/lyric-style';
import { activeSingerCount, getLyricSinger, getStudioSinger, type StudioSinger } from '../domain/singers';
import { clamp, maxWaveformZoom, panWaveform, waveformZoomSteps, zoomWaveform, type WaveformViewport } from '../domain/waveform-viewport';
import { editWaveformTiming, type WaveformTimingEdit, type WaveformTimingField } from '../domain/waveform-timing';
import { StudioIcon } from './StudioIcon';
import { WaveformStemMixer } from './WaveformStemMixer';
import './waveform-timing.css';

type Props = {
  overview: { peaks: Float32Array; duration: number; source: string };
  duration: number;
  position: number;
  lines: readonly LyricLine[];
  singers?: readonly StudioSinger[];
  highlightColor?: string;
  disabled: boolean;
  appearance?: string;
  stems: readonly StudioStem[];
  changeStemVolume(id: string, volume: number): void;
  toggleStemMute(id: string): void;
  seek(value: number): void;
  moveCue(id: string, seconds: number): void;
  selectedCueId?: string;
  showCueTrack?: boolean;
  onCueSelection?(id: string | undefined): void;
  onCueTimingChange?(before: LyricLine, after: LyricLine, edit: WaveformTimingEdit): void;
  onCueTimingFocus?(id: string, edge: WaveformTimingField, wordIndex?: number): void;
  onCueContextMenu?(id: string): void;
  onCueDelete?(id: string): void;
};

type TimingGesture = {
  pointer: number;
  origin: number;
  startPosition: number;
  secondsPerPixel: number;
  line: LyricLine;
  edit: WaveformTimingEdit;
  moved: boolean;
};

function timingBlock(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-waveform-cue-id]') : null;
}

const width = 1024;
const defaultHeight = 108;
const minHeight = 52;
const storedHeightKey = 'tpv-studio-waveform-height';

function savedHeight() {
  try {
    const value = Number(localStorage.getItem(storedHeightKey));
    if (Number.isFinite(value) && value >= minHeight) return value;
  } catch { /* Local storage may be unavailable. */ }
  return defaultHeight;
}

export function WaveformTimeline({ overview, duration, position, lines, singers, highlightColor = defaultLyricStyle.highlightColor,
  disabled, seek, moveCue, appearance, stems, changeStemVolume, toggleStemMute, selectedCueId, showCueTrack = true, onCueSelection, onCueTimingChange,
  onCueTimingFocus, onCueContextMenu, onCueDelete }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const resizeStart = useRef<{ pointer: number; y: number; height: number } | null>(null);
  const gesture = useRef<TimingGesture | null>(null);
  const [viewport, setViewport] = useState<WaveformViewport>({ zoom: 1, offset: 0 });
  const [height, setHeight] = useState(savedHeight);
  const [windowHeight, setWindowHeight] = useState(window.innerHeight);
  const [zoomCursor, setZoomCursor] = useState<'in' | 'out' | ''>('');
  const [draft, setDraft] = useState<{ line: LyricLine; wordIndex?: number } | null>(null);
  const { zoom, offset } = viewport;
  const selected = lines.find(line => line.id === selectedCueId);
  const span = duration / zoom;
  const start = clamp(offset, 0, duration - span);
  const end = start + span;
  const maximumHeight = Math.max(minHeight, Math.min(350, Math.floor(windowHeight * .43)));
  const drawHeight = clamp(height, minHeight, maximumHeight);
  const hasCueTrack = showCueTrack && lines.length > 0;
  const lanes = hasCueTrack ? activeSingerCount(lines, singers) : 1;
  const selectCue = (id: string) => onCueSelection?.(id || undefined);
  const visibleCues = useMemo(() => hasCueTrack && span > 0 ? lines
    .map((line, index) => ({ line: draft?.line.id === line.id ? draft.line : line, index }))
    .filter(({ line }) => line.endSeconds >= start && line.startSeconds < end) : [], [draft, end, hasCueTrack, lines, span, start]);

  useEffect(() => {
    const resizeWindow = () => setWindowHeight(window.innerHeight);
    const modifiersChanged = (event: KeyboardEvent) => setZoomCursor(event.ctrlKey ? event.shiftKey ? 'out' : 'in' : '');
    const cancelEdit = () => {
      const active = gesture.current;
      if (!active) return;
      gesture.current = null;
      setDraft(null);
      if (track.current?.hasPointerCapture(active.pointer)) track.current.releasePointerCapture(active.pointer);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelEdit(); };
    const reset = () => { setZoomCursor(''); cancelEdit(); };
    window.addEventListener('resize', resizeWindow);
    window.addEventListener('keydown', modifiersChanged);
    window.addEventListener('keyup', modifiersChanged);
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('resize', resizeWindow);
      window.removeEventListener('keydown', modifiersChanged);
      window.removeEventListener('keyup', modifiersChanged);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', reset);
    };
  }, []);

  useEffect(() => {
    const element = track.current;
    if (!element || !duration) return;
    const wheel = (event: WheelEvent) => {
      if (gesture.current || !event.ctrlKey && zoom <= 1) return;
      const rect = element.getBoundingClientRect();
      if (!rect.width) return;
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? rect.width : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      if (event.ctrlKey) {
        const delta = clamp((event.deltaY || event.deltaX) * pixels, -220, 220);
        const cursor = (event.clientX - rect.left) / rect.width;
        setViewport(current => zoomWaveform(current, duration, current.zoom * Math.exp(-delta * .004), cursor));
      } else {
        const delta = (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * pixels;
        setViewport(current => panWaveform(current, duration, delta / rect.width));
      }
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [duration, zoom]);

  useEffect(() => {
    const drawing = canvas.current;
    const context = drawing?.getContext('2d');
    if (!drawing || !context || !span) return;
    const theme = getComputedStyle(drawing);
    const color = (name: string, fallback: string) => theme.getPropertyValue(name).trim() || fallback;
    context.fillStyle = color('--waveform-bg', '#0b121d');
    context.fillRect(0, 0, width, drawHeight);
    context.fillStyle = color('--accent', '#0eb7ff');
    if (!overview.peaks.length) return;
    const secondsPerPeak = overview.duration / overview.peaks.length;
    const visibleFirst = Math.max(0, Math.floor(start / secondsPerPeak));
    const visibleLast = Math.min(overview.peaks.length, Math.ceil(end / secondsPerPeak));
    for (let index = visibleFirst; index < visibleLast; index++) {
      const x = (index * secondsPerPeak - start) / span * width;
      const amplitude = Math.min(overview.peaks[index], 1) * drawHeight * (hasCueTrack ? .25 : .46);
      const center = drawHeight * (hasCueTrack ? .28 : .5);
      context.fillRect(x, center - amplitude, Math.max(2, secondsPerPeak / span * width), Math.max(1, amplitude * 2));
    }
  }, [appearance, drawHeight, end, hasCueTrack, overview, span, start]);

  const zoomTo = (value: number) => {
    const cursor = position >= start && position <= end ? (position - start) / span : .5;
    setViewport(current => zoomWaveform(current, duration, value, cursor));
  };
  const resize = (value: number) => {
    const next = Math.round(clamp(value, minHeight, maximumHeight));
    setHeight(next);
    try { localStorage.setItem(storedHeightKey, String(next)); } catch { /* Resize still works for this session. */ }
  };
  const dragResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const anchor = resizeStart.current;
    if (anchor?.pointer === event.pointerId) resize(anchor.height + anchor.y - event.clientY);
  };

  const timeAt = (x: number, element: HTMLElement) => {
    const bounds = element.getBoundingClientRect();
    return start + (x - bounds.left - element.clientLeft) / element.clientWidth * span;
  };

  const beginTimingEdit = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const element = event.currentTarget;
    const at = timeAt(event.clientX, element);
    if (event.ctrlKey) {
      event.preventDefault();
      setViewport(current => zoomWaveform(current, duration, current.zoom * (event.shiftKey ? .5 : 2), (at - start) / span));
      return;
    }
    if (disabled) return;
    const block = timingBlock(event.target);
    const line = lines.find(line => line.id === block?.dataset.waveformCueId);
    if (!line) { seek(clamp(at, 0, duration)); return; }
    if (line.id !== selectedCueId) selectCue(line.id);
    block?.focus({ preventScroll: true });
    if (!onCueTimingChange) { seek(clamp(at, 0, duration)); return; }
    const edge = event.target instanceof HTMLElement ? event.target.dataset.timingEdge : undefined;
    const edit: WaveformTimingEdit = { type: edge === 'start' || edge === 'end' ? edge : 'move',
      wordIndex: block?.dataset.wordIndex === undefined ? undefined : Number(block.dataset.wordIndex) };
    gesture.current = { pointer: event.pointerId, origin: event.clientX, startPosition: at,
      secondsPerPixel: span / element.clientWidth, line, edit, moved: false };
    // Capture on the track because the edited block can leave the viewport.
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveTimingEdit = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId || disabled) return;
    const pixels = event.clientX - active.origin;
    if (!active.moved && Math.abs(pixels) < 4) return;
    active.moved = true;
    const line = editWaveformTiming(active.line, active.edit, pixels * active.secondsPerPixel, duration);
    setDraft({ line, wordIndex: active.edit.wordIndex });
  };

  const finishTimingEdit = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    gesture.current = null;
    setDraft(null);
    if (!commit || disabled || !lines.includes(active.line)) return;
    if (!active.moved) { seek(clamp(active.startPosition, 0, duration)); return; }
    const delta = (event.clientX - active.origin) * active.secondsPerPixel;
    const line = editWaveformTiming(active.line, active.edit, delta, duration);
    if (line !== active.line) onCueTimingChange?.(active.line, line, active.edit);
  };

  if (duration <= 0) return null;
  const cueIsMovable = selected && selected.endSeconds - selected.startSeconds <= duration;
  const renderedSelected = selected?.id === draft?.line.id ? draft?.line : selected;
  const positionStyle = (first: number, last: number, top: number, height: number): CSSProperties => {
    const left = clamp((first - start) / span, 0, 1) * 100;
    const right = clamp((last - start) / span, 0, 1) * 100;
    return { transform: 'translateX(' + left + 'cqw)', width: 'max(3px, ' + (right - left) + '%)', top: top + '%', height: height + '%' };
  };
  const handles = (first: number, last: number) => !disabled && onCueTimingChange && <>
    {first >= start && <span className="waveform-block-edge" data-timing-edge="start" aria-hidden="true" />}
    {last <= end && <span className="waveform-block-edge" data-timing-edge="end" aria-hidden="true" />}
  </>;

  return <div className="waveform-timeline" data-stem-mixer={Boolean(stems.length) || undefined}
    style={{ '--waveform-mixer-height': drawHeight + 2 + 'px' } as CSSProperties}>
    <div className="waveform-resizer" role="separator" aria-label="Resize waveform" aria-orientation="horizontal"
      aria-valuenow={drawHeight} aria-valuemin={minHeight} aria-valuemax={maximumHeight} tabIndex={0}
      onPointerDown={event => {
        if (event.button !== 0) return;
        resizeStart.current = { pointer: event.pointerId, y: event.clientY, height: drawHeight };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={dragResize} onLostPointerCapture={() => { resizeStart.current = null; }}
      onDoubleClick={() => resize(defaultHeight)}
      onKeyDown={event => {
        const step = event.shiftKey ? 36 : 10;
        const next = event.key === 'ArrowUp' ? drawHeight + step : event.key === 'ArrowDown' ? drawHeight - step
          : event.key === 'Home' ? minHeight : event.key === 'End' ? maximumHeight : undefined;
        if (next !== undefined) { event.preventDefault(); resize(next); }
      }}>
      <span />
    </div>
    <div className="waveform-actions">
      <span className="waveform-heading">
        <span className="eyebrow">Waveform</span>
        <span className="waveform-source" data-tip={'Waveform source: ' + overview.source}>{overview.source}</span>
      </span>
      {hasCueTrack ? <div className="row waveform-cue-control">
        <select className="grow" aria-label="Waveform lyric cue" disabled={disabled} value={selected?.id ?? ''} onChange={event => {
          const line = lines.find(entry => entry.id === event.target.value);
          selectCue(event.target.value);
          if (line) {
            seek(clamp(line.startSeconds, 0, duration));
            if (line.startSeconds < start || line.startSeconds > end) {
              setViewport(current => ({ ...current, offset: clamp(line.startSeconds - span / 2, 0, duration - span) }));
            }
          }
        }}>
          <option value="">Select a lyric cue</option>
          {lines.map((line, index) => <option key={line.id} value={line.id}>{index + 1}. {lanes > 1 && getStudioSinger(getLyricSinger(line), singers, highlightColor).name + ' · '}{line.text.slice(0, 90)}</option>)}
        </select>
        <button type="button" disabled={disabled || !cueIsMovable} onClick={() => {
          if (selected) moveCue(selected.id, clamp(position, 0, duration - (selected.endSeconds - selected.startSeconds)));
        }}>Move to playhead</button>
      </div> : <span />}
      <div className="row waveform-zoom">
        <button type="button" className="icon-button small-button" aria-label="Zoom out of waveform" disabled={zoom <= 1}
          data-tip="Zoom out. Ctrl+Shift+click the waveform also zooms out." onClick={() => zoomTo(zoom / 2)}><StudioIcon name="zoomOut" /></button>
        <label className="row muted">Zoom
          <select value={zoom} onChange={event => zoomTo(Number(event.target.value))}>
            {waveformZoomSteps.map(value => <option key={value} value={value}>{value}×</option>)}
            {!waveformZoomSteps.some(value => value === zoom) && <option value={zoom}>{zoom.toFixed(1)}×</option>}
          </select>
        </label>
        <button type="button" className="icon-button small-button" aria-label="Zoom into waveform" disabled={zoom >= maxWaveformZoom}
          data-tip="Zoom in. Ctrl+click or Ctrl+scroll to zoom around the pointer." onClick={() => zoomTo(zoom * 2)}><StudioIcon name="zoomIn" /></button>
      </div>
    </div>
    <WaveformStemMixer stems={stems} disabled={disabled} changeVolume={changeStemVolume} toggleMute={toggleStemMute} />
    <div className="waveform-track" ref={track} style={{ height: drawHeight + 2 }}
      data-editable={!disabled && Boolean(onCueTimingChange) || undefined} data-dragging={draft !== null || undefined}
      data-zoom-cursor={zoomCursor || undefined}
      onPointerEnter={event => setZoomCursor(event.ctrlKey ? event.shiftKey ? 'out' : 'in' : '')}
      onPointerDown={beginTimingEdit} onPointerMove={moveTimingEdit}
      onPointerUp={event => finishTimingEdit(event, true)} onPointerCancel={event => finishTimingEdit(event, false)}
      onLostPointerCapture={event => finishTimingEdit(event, false)}
      onDoubleClick={event => {
        if (disabled || event.ctrlKey) return;
        // The track captures pointer gestures, so recover the cell under the
        // click instead of relying on the browser's retargeted event target.
        const block = timingBlock(document.elementFromPoint(event.clientX, event.clientY));
        const id = block?.dataset.waveformCueId;
        const line = lines.find(line => line.id === id);
        if (!block || !line) return;
        const index = block.dataset.wordIndex === undefined ? undefined : Number(block.dataset.wordIndex);
        const bounds = block.getBoundingClientRect();
        onCueTimingFocus?.(line.id, event.clientX <= bounds.left + bounds.width / 2 ? 'startSeconds' : 'endSeconds', index);
      }}
      onContextMenu={event => {
        if (event.ctrlKey) { event.preventDefault(); return; }
        const id = timingBlock(event.target)?.dataset.waveformCueId;
        if (!id || disabled || !onCueContextMenu) return;
        event.preventDefault();
        if (id !== selectedCueId) selectCue(id);
        onCueContextMenu(id);
      }}>
      <canvas ref={canvas} width={width} height={drawHeight} style={{ height: drawHeight }} aria-hidden="true" />
      {visibleCues.map(({ line, index }) => {
        const singer = getLyricSinger(line);
        const picked = line.id === selectedCueId;
        const lineHeight = 24 / lanes;
        const blockStyle = { ...positionStyle(line.startSeconds, line.endSeconds, 55 + (singer - 1) * lineHeight, lineHeight),
          ...(lanes > 1 && { '--cue-singer-color': getStudioSinger(singer, singers, highlightColor).color }) } as CSSProperties;
        return <div key={line.id} className="waveform-timing-block waveform-cue-block" role="button" tabIndex={picked && !disabled ? 0 : -1}
          aria-label={'Waveform cue ' + (index + 1) + ': ' + line.text} aria-pressed={picked} aria-disabled={disabled || undefined}
          data-waveform-cue-id={line.id} data-selected={picked || undefined}
          data-target={draft?.line.id === line.id && draft.wordIndex === undefined || undefined} style={blockStyle}
          onKeyDown={event => {
            if (disabled) return;
            if (event.key === 'Delete' && onCueDelete) {
              event.preventDefault(); event.stopPropagation();
              if (!event.repeat) onCueDelete(line.id);
              return;
            }
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault(); event.stopPropagation();
            selectCue(line.id);
            onCueTimingFocus?.(line.id, 'startSeconds');
          }}>
          {handles(line.startSeconds, line.endSeconds)}
        </div>;
      })}
      {hasCueTrack && renderedSelected?.words.map((word, index) => {
        if (word.endSeconds < start || word.startSeconds >= end || !word.text.trim()) return null;
        const text = word.text.trim();
        return <div key={index} className="waveform-timing-block waveform-word-block" role="button" tabIndex={-1}
          aria-label={'Waveform word ' + (index + 1) + ': ' + text} aria-disabled={disabled || undefined}
          data-waveform-cue-id={renderedSelected.id} data-word-index={index} data-tip={text} data-tip-delay="500"
          data-target={draft?.wordIndex === index || undefined} style={positionStyle(word.startSeconds, word.endSeconds, 82, 14)}>
          <span className="waveform-word-text" aria-hidden="true">{text}</span>
          {handles(word.startSeconds, word.endSeconds)}
        </div>;
      })}
      {position >= start && position <= end && <span className="waveform-playhead" aria-hidden="true"
        style={{ transform: 'translateX(' + (position - start) / span * 100 + 'cqw)' }} />}
    </div>
    {zoom > 1 && <input aria-label="Waveform viewport" type="range" min={0} max={duration - span} step="0.01" value={start}
      className="waveform-viewport" onChange={event => setViewport(current => ({ ...current, offset: Number(event.target.value) }))} />}
  </div>;
}
