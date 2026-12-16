import { useEffect, useId, useRef, useState } from 'react';
import type { StudioStem } from '../domain/project';
import { StudioIcon } from './StudioIcon';
import './waveform-mixer.css';

type Stem = Pick<StudioStem, 'id' | 'name' | 'url' | 'volume'>;
type Props = {
  stems: readonly Stem[];
  disabled: boolean;
  changeVolume(id: string, volume: number): void;
  toggleMute(id: string): void;
};

function StemControls({ stem, disabled, changeVolume, toggleMute }: {
  stem: Stem; disabled: boolean; changeVolume(volume: number): void; toggleMute(): void;
}) {
  const popoverId = useId();
  const sliderId = useId();
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const muted = stem.volume === 0;
  const percentage = Math.round(stem.volume * 100) + '%';
  const unavailable = !stem.url ? 'This audio file is unavailable.' : undefined;
  const name = stem.name;

  useEffect(() => {
    if (disabled && popover.current?.matches(':popover-open')) popover.current.hidePopover();
  }, [disabled]);

  return <div className="waveform-mixer-row" data-muted={muted || undefined} data-tip={unavailable}>
    <span className="waveform-mixer-name" data-tip={unavailable ?? name}>{name}</span>
    <button type="button" className="icon-button" disabled={disabled || !stem.url} aria-label={'Mute ' + name}
      aria-pressed={muted} data-tip={(muted ? 'Unmute ' : 'Mute ') + name} onClick={toggleMute}>
      <StudioIcon name={muted ? 'volumeMuted' : 'volume'} />
    </button>
    <button type="button" ref={trigger} className="icon-button" disabled={disabled || !stem.url} aria-label={'Adjust ' + name + ' volume'}
      aria-controls={popoverId} aria-expanded={open} data-tip={'Adjust ' + name + ' volume · ' + percentage} popoverTarget={popoverId}>
      <StudioIcon name="sliders" />
    </button>
    <div ref={popover} id={popoverId} className="waveform-mixer-volume" popover="auto"
      onToggle={event => {
        const visible = event.currentTarget.matches(':popover-open');
        setOpen(visible);
        if (visible) slider.current?.focus();
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        popover.current?.hidePopover();
        trigger.current?.focus();
      }}>
      <label htmlFor={sliderId}>{name} volume</label>
      <div className="waveform-mixer-range">
        <input ref={slider} id={sliderId} type="range" min="0" max="1" step="0.01" data-history-drag
          value={stem.volume} aria-valuetext={percentage} onChange={event => changeVolume(Number(event.currentTarget.value))} />
        <output htmlFor={sliderId}>{percentage}</output>
      </div>
    </div>
  </div>;
}

export function WaveformStemMixer({ stems, disabled, changeVolume, toggleMute }: Props) {
  const [compactOpen, setCompactOpen] = useState(false);
  const mixer = useRef<HTMLDivElement>(null);
  const disclosure = useRef<HTMLButtonElement>(null);
  const listId = useId();
  useEffect(() => {
    if (!compactOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !mixer.current?.contains(event.target)) setCompactOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [compactOpen]);

  if (!stems.length) return null;
  return <div ref={mixer} className="waveform-mixer" data-open={compactOpen || undefined}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !compactOpen || !disclosure.current?.getClientRects().length) return;
      event.preventDefault();
      event.stopPropagation();
      setCompactOpen(false);
      disclosure.current.focus();
    }}>
    <button type="button" ref={disclosure} className="waveform-mixer-disclosure" aria-controls={listId}
      aria-expanded={compactOpen} onClick={() => setCompactOpen(current => !current)}>
      <StudioIcon name="sliders" /> Audio tracks <StudioIcon name="chevronDown" />
    </button>
    <section id={listId} aria-label="Audio tracks" className="waveform-mixer-rail">
      <div className="waveform-mixer-heading" data-tip="Control each stem in playback and export.">Audio tracks</div>
      <div className="waveform-mixer-list">
        {stems.map(stem => <StemControls key={stem.id} stem={stem} disabled={disabled}
          changeVolume={volume => changeVolume(stem.id, volume)} toggleMute={() => toggleMute(stem.id)} />)}
      </div>
    </section>
  </div>;
}
