import { useEffect, useId, useState, type ReactNode } from 'react';
import { defaultBrandPalette, maxBrandColors, normalizeHexColor, type BrandPalette } from '../domain/brand-palette';
import { defaultLyricStyle, lyricFonts, lyricLetterSpacing, lyricLineCounts, type CustomLyricFont, type LyricBarStyle, type LyricStyle } from '../domain/lyric-style';
import { HelpTip } from './HelpTip';
import { AppearancePresetControls } from './AppearancePresetControls';
import { PreferenceField, preferenceError } from './PreferencesDialog';
import { VisualSettingsPanel } from './VisualSettingsPanel';
import { AppearanceDisclosure } from './AppearanceDisclosure';
import type { LyricAppearanceSection } from './appearance-sections';

const palette = [
  ['textColor', 'Lyric Text', 'Color of lyrics before the singer reaches them.'],
  ['highlightColor', 'Sung Text', 'Highlight moves through the lyric as the words are sung.'],
  ['outlineColor', 'Text Outline', 'A contrasting edge keeps the lyric readable over images and video.'],
  ['backgroundColor', 'Background', 'Used when no backdrop is selected or when a non-looping backdrop finishes.'],
] as const;

function ColorControl({ label, hint, value, change, reset, alpha = true, swatches }: {
  label: string; hint: string; value: string; change(value: string): void; reset?(): void; alpha?: boolean; swatches?: string;
}) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  const color = (value: string) => normalizeHexColor('#' + value.replace(/^#/, ''), alpha);
  return <div className="color-control">
    <div className="preference-field-label"><span>{label}</span><HelpTip label={label}>{hint + (alpha ? ' Add two hex digits for opacity, like #601CE980 for 50%.' : '')}</HelpTip></div>
    <div className="row">
      <input type="color" list={swatches} aria-label={label + ' color picker'} value={value.slice(0, 7)} onChange={event => change(event.target.value + value.slice(7, 9))} />
      <input type="text" spellCheck={false} maxLength={alpha ? 9 : 7} aria-label={label + ' hex code'} aria-invalid={!color(hex)} value={hex}
        placeholder="#601CE9" onChange={event => {
          const next = event.target.value;
          setHex(next);
          const parsed = color(next);
          if (parsed) change(parsed);
        }} onBlur={() => setHex(value)} />
      {reset && <button type="button" className="field-reset" aria-label={'Reset ' + label} onClick={() => { reset(); setHex(value); }}>Reset</button>}
    </div>
  </div>;
}

function NumberControl({ label, hint, value, min, max, step = 1, change, reset }: {
  label: string; hint: string; value: number; min: number; max: number; step?: number; change(value: number): void; reset(): void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return <PreferenceField label={label} hint={hint} reset={() => { reset(); setDraft(String(value)); }}>
    {id => <input id={id} type="number" min={min} max={max} step={step} value={draft} onChange={event => {
      const typed = event.target.value;
      setDraft(typed);
      const parsed = Number(typed);
      if (typed && Number.isFinite(parsed) && parsed >= min && parsed <= max) change(parsed);
    }} onBlur={() => setDraft(String(value))} />}
  </PreferenceField>;
}

const barGeometry = [
  ['width', 'Width (%)', 1, 100, 1, 'Width relative to the video frame.'],
  ['height', 'Height (%)', .2, 25, .1, 'Height relative to the video frame.'],
  ['x', 'Horizontal Position (%)', 0, 100, 1, 'Left to right position of the bar center.'],
  ['y', 'Vertical Position (%)', 0, 100, 1, 'Top to bottom position of the bar center.'],
] as const;
const barColors = [
  ['fillColor', 'Fill', 'Color of the filled portion.'],
  ['trackColor', 'Track', 'Color of the space still to fill.'],
  ['borderColor', 'Border', 'Outline around the bar.'],
] as const;

function BarControls<Style extends LyricBarStyle>({ title, description, value, defaults, change, children, swatches }: {
  title: string; description: string; value: Style; defaults: Style; change(next: Style): void; children?: ReactNode; swatches: string;
}) {
  return <div className="bar-settings">
      <div className="row"><label className="row lyric-caps">
        <input type="checkbox" checked={value.enabled} onChange={event => change({ ...value, enabled: event.target.checked })} />Show {title}
      </label><HelpTip label={title}>{description}</HelpTip>
        <button type="button" className="field-reset" onClick={() => change(defaults)} aria-label={'Reset ' + title}>Reset</button></div>
      <div className="preferences-fields">{barGeometry.map(([key, label, min, max, step, hint]) => (
        <NumberControl key={key} label={title + ' ' + label} hint={hint} min={min} max={max} step={step} value={value[key]}
          change={number => change({ ...value, [key]: number })} reset={() => change({ ...value, [key]: defaults[key] })} />
      ))}<NumberControl label={title + ' Opacity (%)'} hint="Let the backdrop show through the whole bar." min={0} max={100}
        value={Math.round(value.opacity * 100)} change={opacity => change({ ...value, opacity: opacity / 100 })}
        reset={() => change({ ...value, opacity: defaults.opacity })} />{children}</div>
      <div className="preferences-fields">{barColors.map(([key, label, hint]) => (
        <ColorControl key={key} label={title + ' ' + label} hint={hint} value={value[key]} swatches={swatches}
          change={color => change({ ...value, [key]: color })} reset={() => change({ ...value, [key]: defaults[key] })} />
      ))}</div>
  </div>;
}

export function LyricAppearance({ value, change, close, save, backdrop, loop, changeLoop, chooseBackdrop, clearBackdrop, busy, presets,
  section, changeSection, navigation, dirty, showHighlight = true }: {
  value: LyricStyle; change(next: LyricStyle): void; close(): void; save(): void;
  backdrop?: { path: string; url?: string; motion?: boolean };
  loop: boolean; changeLoop(value: boolean): void; chooseBackdrop(): void; clearBackdrop(): void; busy: boolean;
  presets: ReactNode; navigation?: ReactNode; dirty?: boolean; showHighlight?: boolean;
  section: LyricAppearanceSection | null; changeSection(section: LyricAppearanceSection | null): void;
}) {
  const [fonts, setFonts] = useState<CustomLyricFont[]>([]);
  const [fontBusy, setFontBusy] = useState(false);
  const [error, setError] = useState('');
  const [brandPalette, setBrandPalette] = useState<BrandPalette>(defaultBrandPalette);
  const swatches = useId();
  useEffect(() => { void window.studio.listLyricFonts().then(setFonts).catch(cause => setError(preferenceError(cause))); }, []);
  const selected = value.font === 'custom' && value.customFont ? value.customFont.path : value.font;
  const custom = [...new Map([...(value.customFont ? [value.customFont] : []), ...fonts].map(font => [font.path, font])).values()];
  async function addFont() {
    setFontBusy(true); setError('');
    try {
      const font = await window.studio.addLyricFont();
      if (font) {
        setFonts(current => [...current.filter(item => item.path !== font.path), font]);
        change({ ...value, font: 'custom', customFont: font });
      }
    } catch (cause) { setError(preferenceError(cause)); }
    finally { setFontBusy(false); }
  }
  const disclosure = { section, changeSection };
  const backdropName = backdrop?.path.split(/[\\/]/).at(-1);
  return <VisualSettingsPanel title="Lyric Appearance" busy={busy || fontBusy} dirty={dirty} onSave={save} onCancel={close} navigation={navigation}>
      <datalist id={swatches}>{[...new Set(brandPalette.colors)].map(color => <option key={color} value={color} />)}</datalist>
      {presets}
      <div className="appearance-accordion">
      <AppearanceDisclosure {...disclosure} value="lyricStyle">
      <div className="preferences-fields">
        <PreferenceField label="Font" hint="The selected font is used in both the singer preview and video exports." reset={() => change({ ...value, font: defaultLyricStyle.font })}>
          {id => <div className="row font-select"><select id={id} value={selected} onChange={event => {
            const font = custom.find(item => item.path === event.target.value);
            change(font ? { ...value, font: 'custom', customFont: font } : { ...value, font: event.target.value as LyricStyle['font'] });
          }}>
            {Object.entries(lyricFonts).map(([id, font]) => <option key={id} value={id}>{font.label}</option>)}
            {!!custom.length && <optgroup label="Custom Fonts">{custom.map(font => <option key={font.path} value={font.path}>{font.family}</option>)}</optgroup>}
          </select><button type="button" disabled={fontBusy} data-tip="Import a TrueType or OpenType font into your KaraStudio library." onClick={() => void addFont()}>Add Font…</button></div>}
        </PreferenceField>
        <PreferenceField label="Lines on Screen" hint="Reserve this many centered lyric rows and show nearby upcoming lines." reset={() => change({ ...value, linesPerScreen: defaultLyricStyle.linesPerScreen })}>
          {id => <select id={id} value={value.linesPerScreen} onChange={event => change({ ...value, linesPerScreen: Number(event.target.value) })}>
            {lyricLineCounts.map(count => <option key={count} value={count}>{count}</option>)}
          </select>}
        </PreferenceField>
      </div>
      <div className="preferences-fields">
        <NumberControl label="Font Size (px)" hint="Target size in a 1080p video. Long lines and crowded layouts can shrink to fit." min={24} max={220}
          value={value.fontSize} change={fontSize => change({ ...value, fontSize })} reset={() => change({ ...value, fontSize: defaultLyricStyle.fontSize })} />
        <NumberControl label="Line Height (%)" hint="Spacing between lyric rows as a percentage of the font size." min={105} max={260}
          value={value.leading} change={leading => change({ ...value, leading })} reset={() => change({ ...value, leading: defaultLyricStyle.leading })} />
        <NumberControl label="Letter Spacing (px)" hint="Add or remove space between characters. The value scales with the lyric font in preview and export."
          min={lyricLetterSpacing.min} max={lyricLetterSpacing.max} step={.5} value={value.letterSpacing}
          change={letterSpacing => change({ ...value, letterSpacing })} reset={() => change({ ...value, letterSpacing: defaultLyricStyle.letterSpacing })} />
      </div>
      <div className="row">
        <label className="row lyric-caps"><input type="checkbox" checked={value.allCaps} onChange={event => change({ ...value, allCaps: event.target.checked })} />All Caps</label>
        <HelpTip label="All Caps">Display lyrics in uppercase while keeping the original text in the lyric editor and lyric files.</HelpTip>
        <button type="button" className="field-reset" aria-label="Reset All Caps" onClick={() => change({ ...value, allCaps: defaultLyricStyle.allCaps })}>Reset</button>
      </div>
      <div className="preferences-fields">
        {palette.filter(([key]) => showHighlight || key !== 'highlightColor').map(([key, label, hint]) => <ColorControl key={key} label={label} hint={hint} value={value[key]} swatches={swatches} alpha={key !== 'backgroundColor'}
          change={color => change({ ...value, [key]: color })} reset={() => change({ ...value, [key]: defaultLyricStyle[key] })} />)}
      </div>
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="backdrop">
        <div className="toolbar">
          <button type="button" disabled={busy} onClick={chooseBackdrop}
            data-tip={backdropName ? 'Replace ' + backdropName + ' with another image or video.' : 'Choose a video or a still image to show behind the lyrics.'}>
            {backdrop ? 'Change Backdrop…' : 'Choose Backdrop…'}</button>
          {backdrop && <button type="button" disabled={busy} onClick={clearBackdrop}
            data-tip={'Remove ' + backdropName + ' and show the project’s background color.'}>Remove</button>}
        </div>
        {backdrop && <div className="row backdrop-selection">
          {backdrop.url && (backdrop.motion
            ? <video className="backdrop-thumbnail" src={backdrop.url} muted playsInline preload="metadata" aria-hidden="true" />
            : <img className="backdrop-thumbnail" src={backdrop.url} alt="" />)}
          <div><div className="muted" data-tip={backdropName}>{backdropName}</div>
            {backdrop.motion && <label className="row lyric-caps"><input type="checkbox" checked={loop} disabled={busy}
              onChange={event => changeLoop(event.target.checked)} />Loop</label>}
          </div>
        </div>}
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="progress">
      <BarControls title="Song Progress Bar" description="Fill from left to right as the song plays." value={value.progressBar}
        defaults={defaultLyricStyle.progressBar} change={progressBar => change({ ...value, progressBar })} swatches={swatches} />
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="leadIn">
        <div className="bar-settings">
          <div className="row">
            <label className="row lyric-caps"><input type="checkbox" checked={value.leadInCue.enabled}
              onChange={event => change({ ...value, leadInCue: { ...value.leadInCue, enabled: event.target.checked } })} />Repeat After Lyric Gaps</label>
            <HelpTip label="Lead-In Cue">A cursor glides toward the lyric and reaches it just as singing starts. The first line always has a count-in.</HelpTip>
            <button type="button" className="field-reset" aria-label="Reset Lead-In Cue" onClick={() => change({ ...value, leadInCue: defaultLyricStyle.leadInCue })}>Reset</button>
          </div>
          <NumberControl label="Minimum Lyric Gap (seconds)" hint="The shortest pause between sung lines that can show a lead-in cue." min={.5} max={120} step={.5}
            value={value.leadInCue.minimumGap} change={minimumGap => change({ ...value, leadInCue: { ...value.leadInCue, minimumGap } })}
            reset={() => change({ ...value, leadInCue: { ...value.leadInCue, minimumGap: defaultLyricStyle.leadInCue.minimumGap } })} />
        </div>
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="countdown">
      <BarControls title="Countdown Bar" description="Fill during long breaks and clear before the next lyrics fade in." value={value.countdownBar}
        defaults={defaultLyricStyle.countdownBar} change={countdownBar => change({ ...value, countdownBar })} swatches={swatches}>
        <NumberControl label="Minimum Break (seconds)" hint="The shortest gap that can show a countdown." min={2} max={120} step={.5}
          value={value.countdownBar.minimumBreak} change={minimumBreak => change({ ...value, countdownBar: { ...value.countdownBar, minimumBreak } })}
          reset={() => change({ ...value, countdownBar: { ...value.countdownBar, minimumBreak: defaultLyricStyle.countdownBar.minimumBreak } })} />
      </BarControls>
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="brandPalette">
        <div className="stack bar-settings">
          <AppearancePresetControls kind="palette" value={brandPalette} onChange={setBrandPalette} restoreStyle={setBrandPalette} />
          <div className="preferences-fields">{brandPalette.colors.map((color, index) => (
            <div key={index} className="row brand-palette-entry">
              <ColorControl label={'Brand Color ' + (index + 1)} hint="Available in lyric and bar color pickers." value={color} alpha={false}
                change={next => setBrandPalette(current => ({ colors: current.colors.map((value, at) => at === index ? next : value) }))} />
              <button type="button" className="field-reset" aria-label={'Remove brand color ' + (index + 1)}
                onClick={() => setBrandPalette(current => ({ colors: current.colors.filter((_, at) => at !== index) }))}>Remove</button>
            </div>
          ))}</div>
          <button type="button" disabled={brandPalette.colors.length >= maxBrandColors}
            onClick={() => setBrandPalette(current => ({ colors: [...current.colors, '#ffffff'] }))}>Add Color</button>
        </div>
      </AppearanceDisclosure>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row preference-actions"><button type="button" onClick={() => change({ ...defaultLyricStyle })}>Reset to Factory Defaults</button></div>
  </VisualSettingsPanel>;
}
