import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';
import type { LyricLine, StudioStem, TimedWord } from '../domain/project';
import { defaultLyricStyle } from '../domain/lyric-style';
import { activeSingerCount, getLyricSinger, getStudioSinger, type StudioSinger } from '../domain/singers';
import { clamp, maxWaveformZoom, panWaveform, waveformZoomSteps, zoomWaveform, type WaveformViewport } from '../domain/waveform-viewport';
import { editWaveformTiming, type WaveformTimingEdit, type WaveformTimingField } from '../domain/waveform-timing';
import type { WordTimingDrafts } from '../domain/manual-timing';
import { sameBlock, type BlockRef, type moveBlocks } from '../domain/waveform-selection';
import { useWaveformSelection } from './useWaveformSelection';
import type { LyricWordRef } from '../domain/word-edits';
import { StudioIcon } from './StudioIcon';
import { WaveformStemMixer } from './WaveformStemMixer';
import './waveform-timing.css';

type WordClipboardAction = 'copy' | 'cut' | 'paste';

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
  selectedWord?: LyricWordRef;
  showCueTrack?: boolean;
  onCueSelection?(id: string | undefined): void;
  onCueTimingChange?(before: LyricLine, after: LyricLine, edit: WaveformTimingEdit): void;
  onCueTimingFocus?(id: string, edge: WaveformTimingField, wordIndex?: number): void;
  onCueContextMenu?(id: string): void;
  onCueDelete?(id: string): void;
  onWordSelection?(word: LyricWordRef | undefined): void;
  onWordEdit?(lineId: string, wordIndex: number): void;
  onWordContextMenu?(lineId: string, wordIndex: number): void;
  onWordMove?(lineId: string, wordIndex: number, seconds: number, targetCueId?: string): void;
  wordTimingDrafts: WordTimingDrafts;
  searchPosition?: { at: number };
  onGroupMove?(result: NonNullable<ReturnType<typeof moveBlocks>>): void;
  onGroupDelete?(refs: BlockRef[]): void;
  onWordClipboard?(action: WordClipboardAction, word?: LyricWordRef, blocks?: BlockRef[]): boolean;
  onWordDelete?(lineId: string, wordIndex: number): void;
};

type TimingGesture = {
  pointer: number;
  origin: number;
  originY: number;
  startPosition: number;
  secondsPerPixel: number;
  line: LyricLine;
  edit: WaveformTimingEdit;
  moved: boolean;
};

function timingBlock(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-waveform-cue-id]') : null;
}

function wordInBlock(block: HTMLElement | null): LyricWordRef | undefined {
  const lineId = block?.dataset.waveformCueId;
  const index = block?.dataset.wordIndex;
  return lineId && index !== undefined ? { lineId, wordIndex: Number(index) } : undefined;
}

function cueAtPointer(event: ReactPointerEvent<HTMLDivElement>) {
  const block = timingBlock(document.elementFromPoint(event.clientX, event.clientY));
  return block && event.currentTarget.contains(block) && block.dataset.wordIndex === undefined
    ? block.dataset.waveformCueId : undefined;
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
  disabled, seek, moveCue, appearance, stems, changeStemVolume, toggleStemMute, selectedCueId, selectedWord, showCueTrack = true,
  onCueSelection, onCueTimingChange, onCueTimingFocus, onCueContextMenu, onCueDelete, onWordSelection, onWordEdit, onWordContextMenu,
  onWordMove, onWordClipboard, onWordDelete, wordTimingDrafts, searchPosition, onGroupMove, onGroupDelete }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const resizeStart = useRef<{ pointer: number; y: number; height: number } | null>(null);
  const gesture = useRef<TimingGesture | null>(null);
  const [viewport, setViewport] = useState<WaveformViewport>({ zoom: 1, offset: 0 });
  const [height, setHeight] = useState(savedHeight);
  const [windowHeight, setWindowHeight] = useState(window.innerHeight);
  const [zoomCursor, setZoomCursor] = useState<'in' | 'out' | ''>('');
  const [draft, setDraft] = useState<{ line: LyricLine; wordIndex?: number; dropCueId?: string } | null>(null);
  const { zoom, offset } = viewport;
  const selected = lines.find(line => line.id === selectedCueId);
  const span = duration / zoom;
  const start = clamp(offset, 0, duration - span);
  const end = start + span;
  const maximumHeight = Math.max(minHeight, Math.min(350, Math.floor(windowHeight * .43)));
  const drawHeight = clamp(height, minHeight, maximumHeight);
  const hasCueTrack = showCueTrack && lines.length > 0;
  const group = useWaveformSelection(lines, wordTimingDrafts, duration, hasCueTrack && !disabled, seek, onGroupMove);
  const lanes = hasCueTrack ? activeSingerCount(lines, singers) : 1;
  const selectCue = (id: string) => {
    onWordSelection?.(undefined);
    onCueSelection?.(id || undefined);
  };
  const selectWord = (word: LyricWordRef) => {
    if (word.lineId !== selectedCueId) selectCue(word.lineId);
    if (word.lineId !== selectedWord?.lineId || word.wordIndex !== selectedWord?.wordIndex) onWordSelection?.(word);
  };
  const displayLines = group.move?.lines ?? lines;
  const visibleCues = useMemo(() => hasCueTrack && span > 0 ? displayLines
    .map((line, index) => ({ line: draft?.line.id === line.id ? draft.line : line, index }))
    .filter(({ line }) => line.endSeconds >= start && line.startSeconds < end) : [], [draft, end, hasCueTrack, displayLines, span, start]);

  useEffect(() => {
    if (!searchPosition) return;
    group.clear();
    setViewport(current => {
      const span = duration / current.zoom;
      if (searchPosition.at >= current.offset && searchPosition.at <= current.offset + span) return current;
      return { ...current, offset: clamp(searchPosition.at - span * .4, 0, duration - span) };
    });
  }, [searchPosition]);

  useEffect(() => {
    const resizeWindow = () => setWindowHeight(window.innerHeight);
    const modifiersChanged = (event: KeyboardEvent) => setZoomCursor(event.ctrlKey ? event.shiftKey ? 'out' : 'in' : '');
    const cancelEdit = () => {
      const pending = group.gesture.current;
      group.cancel();
      if (pending && track.current?.hasPointerCapture(pending.pointer)) track.current.releasePointerCapture(pending.pointer);
      const active = gesture.current;
      if (!active) return;
      gesture.current = null;
      setDraft(null);
      if (track.current?.hasPointerCapture(active.pointer)) track.current.releasePointerCapture(active.pointer);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!group.gesture.current && !gesture.current) group.clear();
      cancelEdit();
    };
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
      if (gesture.current || group.gesture.current || !event.ctrlKey && zoom <= 1) return;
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

  const draggedWordStart = (word: TimedWord, delta: number) => clamp(word.startSeconds + delta, 0, duration);

  const handleClipboard = (action: WordClipboardAction, event: SyntheticEvent<HTMLDivElement>) => {
    if (disabled || !showCueTrack || gesture.current || group.gesture.current || !onWordClipboard) return;
    const block = timingBlock(event.target);
    const word = block ? wordInBlock(block) : selectedWord;
    const blocks = group.refs.length ? group.refs : block && !word ? [{ lineId: block.dataset.waveformCueId! }] : undefined;
    if (action !== 'paste' && !word && !blocks) return;
    if (!onWordClipboard(action, word, blocks)) return;
    event.preventDefault();
    event.stopPropagation();
    if (action === 'cut') track.current?.focus({ preventScroll: true });
  };

  const beginTimingEdit = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || group.gesture.current || gesture.current) return;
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
    const word = wordInBlock(block);
    if (group.begin(event, word ?? (line ? { lineId: line.id } : undefined), at, span / element.clientWidth)) return;
    if (!line) {
      if (showCueTrack) element.focus({ preventScroll: true });
      seek(clamp(at, 0, duration));
      return;
    }
    if (word) selectWord(word);
    else if (line.id !== selectedCueId) selectCue(line.id);
    else onWordSelection?.(undefined);
    block?.focus({ preventScroll: true });
    const edge = event.target instanceof HTMLElement ? event.target.dataset.timingEdge : undefined;
    const edit: WaveformTimingEdit = { type: edge === 'start' || edge === 'end' ? edge : 'move',
      wordIndex: word?.wordIndex };
    if (!onCueTimingChange && !(word && onWordMove && edit.type === 'move')) {
      seek(clamp(at, 0, duration));
      return;
    }
    gesture.current = { pointer: event.pointerId, origin: event.clientX, startPosition: at,
      originY: event.clientY, secondsPerPixel: span / element.clientWidth, line, edit, moved: false };
    // Capture on the track because the edited block can leave the viewport.
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveTimingEdit = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (group.update(event)) return;
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId || disabled) return;
    const pixels = event.clientX - active.origin;
    const { edit, line } = active;
    const word = edit.wordIndex !== undefined ? line.words[edit.wordIndex] : undefined;
    const movingWord = word && edit.type === 'move' && onWordMove;
    const distance = movingWord ? Math.hypot(pixels, event.clientY - active.originY) : Math.abs(pixels);
    if (!active.moved && distance < 4) return;
    active.moved = true;
    const delta = pixels * active.secondsPerPixel;
    if (word && movingWord && edit.wordIndex !== undefined) {
      const startSeconds = draggedWordStart(word, delta);
      const endSeconds = Math.min(duration, startSeconds + word.endSeconds - word.startSeconds);
      const words = line.words.slice();
      words[edit.wordIndex] = { ...word, startSeconds, endSeconds };
      setDraft({ line: { ...line, words }, wordIndex: edit.wordIndex, dropCueId: cueAtPointer(event) });
      return;
    }
    setDraft({ line: editWaveformTiming(line, edit, delta, duration), wordIndex: edit.wordIndex });
  };

  const finishTimingEdit = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    if (group.finish(event, commit)) return;
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    gesture.current = null;
    setDraft(null);
    if (!commit || disabled || !lines.includes(active.line)) return;
    if (!active.moved) { seek(clamp(active.startPosition, 0, duration)); return; }
    const delta = (event.clientX - active.origin) * active.secondsPerPixel;
    const index = active.edit.wordIndex;
    if (active.edit.type === 'move' && index !== undefined && onWordMove) {
      const word = active.line.words[index];
      if (word) onWordMove(active.line.id, index, draggedWordStart(word, delta), cueAtPointer(event));
      return;
    }
    const line = editWaveformTiming(active.line, active.edit, delta, duration);
    if (line !== active.line) onCueTimingChange?.(active.line, line, active.edit);
  };

  if (duration <= 0) return null;
  const cueIsMovable = selected && selected.endSeconds - selected.startSeconds <= duration;
  const wordLane = visibleCues.filter(({ line }) =>
    line.id === selectedCueId || group.visible.some(ref => ref.lineId === line.id && ref.wordIndex !== undefined)
    || lanes === 1 && (line.endSeconds - line.startSeconds) / span * width > line.words.length * 12);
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
        <span className="eyebrow" data-tip="Drag from empty space to select blocks. Shift-click or Shift-drag to add more. Drag a selection to move it.">Waveform</span>
        <span className="waveform-source" aria-live="polite" data-tip={group.visible.length ? 'Copy, cut or drag the selected blocks. Escape clears the selection.' : 'Waveform source: ' + overview.source}>
          {group.visible.length ? group.visible.length + ' selected' + (group.move ? ' · ' + Math.round(group.move.delta * 1000) + ' ms' : '') : overview.source}
        </span>
      </span>
      {hasCueTrack ? <div className="row waveform-cue-control">
        <select className="grow" aria-label="Waveform lyric cue" disabled={disabled} value={selected?.id ?? ''} onChange={event => {
          const line = lines.find(entry => entry.id === event.target.value);
          group.clear();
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
        <button type="button" disabled={disabled || !cueIsMovable || !!group.refs.length} onClick={() => {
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
      role="group" aria-label="Waveform timeline" tabIndex={showCueTrack && !disabled ? 0 : undefined}
      data-editable={!disabled && Boolean(onCueTimingChange) || undefined} data-dragging={Boolean(draft || group.move) || undefined}
      data-zoom-cursor={zoomCursor || undefined}
      onPointerEnter={event => setZoomCursor(event.ctrlKey ? event.shiftKey ? 'out' : 'in' : '')}
      onBlur={event => { if (event.relatedTarget instanceof Element && !event.relatedTarget.closest('.waveform-timeline')) group.clear(); }}
      onPointerDown={beginTimingEdit} onPointerMove={moveTimingEdit}
      onPointerUp={event => finishTimingEdit(event, true)} onPointerCancel={event => finishTimingEdit(event, false)}
      onLostPointerCapture={event => finishTimingEdit(event, false)}
      onCopy={event => handleClipboard('copy', event)}
      onCut={event => handleClipboard('cut', event)}
      onPaste={event => handleClipboard('paste', event)}
      onKeyDown={event => {
        if (event.key === 'Delete' && group.refs.length && !disabled && !group.gesture.current && onGroupDelete) {
          event.preventDefault(); event.stopPropagation();
          if (!event.repeat) onGroupDelete(group.refs);
          return;
        }
        if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.repeat) return;
        const key = event.key.toLowerCase();
        if (key === 'c') handleClipboard('copy', event);
        if (key === 'x') handleClipboard('cut', event);
        if (key === 'v') handleClipboard('paste', event);
      }}
      onDoubleClick={event => {
        if (disabled || event.ctrlKey) return;
        group.clear();
        // The track captures pointer gestures, so recover the cell under the
        // click instead of relying on the browser's retargeted event target.
        const block = timingBlock(document.elementFromPoint(event.clientX, event.clientY));
        const id = block?.dataset.waveformCueId;
        const line = lines.find(line => line.id === id);
        if (!block || !line) return;
        const word = wordInBlock(block);
        if (word && onWordEdit) {
          onWordEdit(word.lineId, word.wordIndex);
          return;
        }
        const bounds = block.getBoundingClientRect();
        onCueTimingFocus?.(line.id, event.clientX <= bounds.left + bounds.width / 2 ? 'startSeconds' : 'endSeconds', word?.wordIndex);
      }}
      onContextMenu={event => {
        if (event.ctrlKey) { event.preventDefault(); return; }
        if (disabled) return;
        group.clear();
        const block = timingBlock(event.target);
        const word = wordInBlock(block);
        if (word) {
          if (!onWordContextMenu) return;
          event.preventDefault();
          selectWord(word);
          block?.focus({ preventScroll: true });
          onWordContextMenu(word.lineId, word.wordIndex);
          return;
        }
        const id = block?.dataset.waveformCueId;
        if (!id || !onCueContextMenu) return;
        event.preventDefault();
        if (id !== selectedCueId) selectCue(id);
        else onWordSelection?.(undefined);
        onCueContextMenu(id);
      }}>
      <canvas ref={canvas} width={width} height={drawHeight} style={{ height: drawHeight }} aria-hidden="true" />
      {visibleCues.map(({ line, index }) => {
        const singer = getLyricSinger(line);
        const picked = group.visible.length ? group.visible.some(ref => sameBlock(ref, { lineId: line.id })) : line.id === selectedCueId;
        const lineHeight = 24 / lanes;
        const blockStyle = { ...positionStyle(line.startSeconds, line.endSeconds, 55 + (singer - 1) * lineHeight, lineHeight),
          ...(lanes > 1 && { '--cue-singer-color': getStudioSinger(singer, singers, highlightColor).color }) } as CSSProperties;
        return <div key={line.id} className="waveform-timing-block waveform-cue-block" role="button" tabIndex={picked && !disabled ? 0 : -1}
          aria-label={'Waveform cue ' + (index + 1) + ': ' + line.text} aria-pressed={picked} aria-disabled={disabled || undefined}
          data-waveform-cue-id={line.id} data-selected={picked || undefined}
          data-target={draft?.line.id === line.id && draft.wordIndex === undefined || undefined} style={blockStyle}
          data-drop-target={draft?.dropCueId === line.id || undefined}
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
      {wordLane.map(({ line: renderedSelected }) => renderedSelected.words.map((word, index) => {
        if (word.endSeconds < start || word.startSeconds >= end || !word.text.trim()) return null;
        const text = word.text.trim();
        const picked = group.visible.length ? group.visible.some(ref => sameBlock(ref, { lineId: renderedSelected.id, wordIndex: index }))
          : selectedWord?.lineId === renderedSelected.id && selectedWord.wordIndex === index;
        return <div key={renderedSelected.id + ':' + index} className="waveform-timing-block waveform-word-block" role="button"
          tabIndex={disabled || renderedSelected.id !== selectedCueId ? -1 : 0}
          aria-label={'Waveform word ' + (index + 1) + ': ' + text} aria-pressed={picked} aria-disabled={disabled || undefined}
          data-waveform-cue-id={renderedSelected.id} data-word-index={index} data-tip={text} data-tip-delay="500"
          data-selected={picked || undefined} data-target={draft?.line.id === renderedSelected.id && draft?.wordIndex === index || undefined}
          style={positionStyle(word.startSeconds, word.endSeconds, 82, 14)}
          onFocus={() => {
            if (!disabled) selectWord({ lineId: renderedSelected.id, wordIndex: index });
          }}
          onKeyDown={event => {
            if (disabled || event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === 'Delete' && onWordDelete) {
              event.preventDefault(); event.stopPropagation();
              if (!event.repeat) {
                onWordDelete(renderedSelected.id, index);
                track.current?.focus({ preventScroll: true });
              }
            } else if ((event.key === 'Enter' || event.key === ' ') && onWordEdit) {
              event.preventDefault(); event.stopPropagation();
              if (!event.repeat) onWordEdit(renderedSelected.id, index);
            }
          }}>
          <span className="waveform-word-text" aria-hidden="true">{text}</span>
          {handles(word.startSeconds, word.endSeconds)}
        </div>;
      }))}
      {group.box && <div className="waveform-marquee" aria-hidden="true"
        style={{ left: group.box.left, top: group.box.top, width: group.box.width, height: group.box.height }} />}
      {position >= start && position <= end && <span className="waveform-playhead" aria-hidden="true"
        style={{ transform: 'translateX(' + (position - start) / span * 100 + 'cqw)' }} />}
    </div>
    {zoom > 1 && <input aria-label="Waveform viewport" type="range" min={0} max={duration - span} step="0.01" value={start}
      className="waveform-viewport" onChange={event => setViewport(current => ({ ...current, offset: Number(event.target.value) }))} />}
  </div>;
}
