/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useState, type CSSProperties } from 'react';
import { singerSlots, type LyricSinger, type StudioSinger } from '../domain/singers';

const singerName = (singer: StudioSinger, slot: LyricSinger) => singer.name.trim() || 'Singer ' + slot;

export function CueSingerSelect({ singers, value, label, change, disabled, compact = false }: {
  singers: StudioSinger[]; value?: LyricSinger;
  label: string; change(value: LyricSinger): void; disabled: boolean; compact?: boolean;
}) {
  const singer = value && singers[value - 1];
  return <div className={'cue-singer-select' + (compact ? ' compact' : '')}
    style={{ '--singer-color': singer ? singer.color : 'transparent' } as CSSProperties}>
    <select value={value ?? ''} aria-label={label} disabled={disabled}
      title={singer && value ? singerName(singer, value) : undefined}
      onChange={event => {
        const slot = singerSlots.find(slot => String(slot) === event.target.value);
        if (slot) change(slot);
      }}>
      {value === undefined && <option value="" disabled>Assign Singer</option>}
      {singers.map((singer, index) => {
        const slot = singerSlots[index];
        const name = singerName(singer, slot);
        return <option key={slot} value={slot}>{compact ? slot + ' · ' + name : name}</option>;
      })}
    </select>
  </div>;
}

function SingerColor({ label, value, disabled, change }: {
  label: string; value: string; disabled: boolean; change(value: string): void;
}) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  const valid = /^#?[a-f0-9]{6}$/i.test(hex);
  return <div className="row singer-color-controls">
    <input type="color" value={value} aria-label={label + ' highlight color'} disabled={disabled}
      onChange={event => change(event.target.value)} />
    <input type="text" spellCheck={false} maxLength={7} aria-label={label + ' highlight hex code'} aria-invalid={!valid}
      value={hex} disabled={disabled} onBlur={() => setHex(value)} onChange={event => {
        const next = event.target.value;
        setHex(next);
        if (/^#?[a-f0-9]{6}$/i.test(next)) change('#' + next.replace(/^#/, '').toLowerCase());
      }} />
  </div>;
}

export function SingersControl({ singers, open, setOpen, disabled, setCount, selectedCount, assign, update }: {
  singers: StudioSinger[]; open: boolean; setOpen(value: boolean): void; disabled: boolean;
  setCount(count: LyricSinger): void; selectedCount: number; assign(slot: LyricSinger): void;
  update(slot: LyricSinger, value: Partial<StudioSinger>): void;
}) {
  const count = singers.length || 1;
  return <details className="workspace-details singer-controls" open={open}
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Singers <span className="summary-pill">{count === 1 ? 'Solo' : count}</span></summary>
    <div className="stack detail-content">
      <label className="field-label">Number of Singers
        <select value={count} disabled={disabled}
          data-tip="Each line has one singer. Overlapping cues can be assigned to different singers."
          onChange={event => {
            const slot = singerSlots.find(slot => String(slot) === event.target.value);
            if (slot) setCount(slot);
          }}>
          {singerSlots.map(slot => <option key={slot} value={slot}>{slot === 1 ? '1 · Solo' : String(slot)}</option>)}
        </select>
      </label>
      {singers.length > 0 &&
        <div className="singer-settings-table" role="group" aria-label="Singer names and highlight colors">
          <div className="singer-settings-head muted" aria-hidden="true"><span>Singer</span><span>Highlight Color</span></div>
          {singers.map((singer, index) => {
            const slot = singerSlots[index], label = 'Singer ' + slot;
            return <div className="singer-settings-row" key={slot}>
              <input type="text" aria-label={label + ' name'} placeholder={label} value={singer.name}
                maxLength={80} disabled={disabled} onChange={event => update(slot, { name: event.target.value })} />
              <SingerColor label={label} value={singer.color} disabled={disabled} change={color => update(slot, { color })} />
            </div>;
          })}
        </div>}
      {count > 1 &&
        <div className="row singer-assign-selected">
          <CueSingerSelect singers={singers} label="Assign singer to selected cues" disabled={disabled || !selectedCount} change={assign} />
          <span className="muted">{selectedCount ? selectedCount + (selectedCount === 1 ? ' selected cue' : ' selected cues') : 'Check cues to assign together.'}</span>
        </div>}
    </div>
  </details>;
}
