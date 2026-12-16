/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { CSSProperties } from 'react';
import { singerSlots, type LyricSinger, type StudioSinger } from '../domain/singers';

import { ColorSwatch } from './AppearanceColorControl';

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

export function SingersControl({ singers, open, setOpen, disabled, setCount, openColors, canAssign, openAssignment, update }: {
  singers: StudioSinger[]; open: boolean; setOpen(value: boolean): void; disabled: boolean;
  setCount(count: LyricSinger): void; openColors(): void; canAssign: boolean; openAssignment(button: HTMLButtonElement): void;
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
        <div className="singer-settings-table" role="group" aria-label="Singer names and colors">
          {singers.map((singer, index) => {
            const slot = singerSlots[index], label = 'Singer ' + slot;
            return <div className="singer-settings-row" key={slot}>
              <input type="text" aria-label={label + ' name'} placeholder={label} value={singer.name}
                maxLength={80} disabled={disabled} onChange={event => update(slot, { name: event.target.value })} />
              <span className="singer-list-color" data-tip={singer.color}><ColorSwatch color={singer.color} /></span>
            </div>;
          })}
          <button type="button" disabled={disabled} onClick={openColors}>Edit Singer Colors…</button>
        </div>}
      {count > 1 &&
        <div className="row singer-assign-selected">
          <button type="button" disabled={disabled || !canAssign} aria-haspopup="dialog" onClick={event => openAssignment(event.currentTarget)}>Assign Cues…</button>
        </div>}
    </div>
  </details>;
}
