import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { defaultBrandPalette, normalizeHexColor } from '../domain/brand-palette';
import { FieldReset } from './FieldReset';
import { HelpTip } from './HelpTip';
import { StudioIcon } from './StudioIcon';

export const BrandPaletteContext = createContext(defaultBrandPalette);

export function ColorSwatch({ color }: { color: string }) {
  return <span className="color-swatch" aria-hidden="true"><span style={{ backgroundColor: color }} /></span>;
}

export function ColorControl({ label, hint, value, change, reset, disabled = false }: {
  label: string; hint?: string; value: string; change(value: string): void; reset?(): void; disabled?: boolean;
}) {
  const { colors } = useContext(BrandPaletteContext);
  const [hex, setHex] = useState(value);
  const [open, setOpen] = useState(false);
  const swatchButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setHex(value), [value]);
  const parse = (text: string) => normalizeHexColor('#' + text.replace(/^#/, ''), true);
  const opacity = Math.round(Number.parseInt(value.slice(7, 9) || 'ff', 16) * 100 / 255);
  return <div className="color-control" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
      swatchButton.current?.focus();
    }
  }}>
    <div className="preference-field-label"><span>{label}</span>
      {hint && <HelpTip label={label}>{hint}</HelpTip>}
      {reset && <FieldReset label={label} onClick={() => { setHex(value); reset(); }} disabled={disabled} />}
    </div>
    <div className="row color-entry">
      <input type="color" data-history-drag aria-label={label + ' color picker'} disabled={disabled}
        value={value.slice(0, 7)} onChange={event => change(event.target.value + value.slice(7, 9))} />
      <input type="text" data-history-edit spellCheck={false} maxLength={9} aria-label={label + ' hex code'}
        aria-invalid={!parse(hex)} value={hex} disabled={disabled} onChange={event => {
          const next = event.target.value;
          setHex(next);
          const parsed = parse(next);
          if (parsed) change(parsed);
        }} onBlur={() => setHex(value)} />
      <button type="button" className="color-palette-button" ref={swatchButton} disabled={disabled || !colors.length}
        aria-label={'Brand palette for ' + label} aria-expanded={open && !disabled} data-tip={'Choose a brand color for ' + label + '.'}
        onClick={() => setOpen(current => !current)}><StudioIcon name="palette" /></button>
    </div>
    {open && !disabled && <div className="color-swatch-options" role="group" aria-label={'Brand colors for ' + label}>
      {[...new Set(colors)].map(color => <button type="button" key={color} aria-label={label + ' ' + color} data-tip={color}
        onClick={() => { change(color); setOpen(false); swatchButton.current?.focus(); }}><ColorSwatch color={color} /></button>)}
    </div>}
    <label className="color-opacity"><span>Opacity</span>
      <input type="range" data-history-drag aria-label={label + ' opacity'} aria-valuetext={opacity + '%'}
        min={0} max={100} value={opacity} disabled={disabled} onChange={event => {
          const alpha = Math.round(Number(event.target.value) * 255 / 100);
          change(value.slice(0, 7) + (alpha === 255 ? '' : alpha.toString(16).padStart(2, '0')));
        }} />
      <span>{opacity}%</span>
    </label>
  </div>;
}
