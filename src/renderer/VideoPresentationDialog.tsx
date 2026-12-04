import { useEffect, useId, useState, type ReactNode } from 'react';
import { lyricFonts, type CustomLyricFont } from '../domain/lyric-style';
import { logoCorners, logoMarginLimit, normalizeVideoPresentation, videoTransitions, type TitleCardStyle, type VideoAnimation, type VideoPresentation, type VideoTransition } from '../domain/video-presentation';
import { TitlePresetControls } from './AppearancePresetControls';
import { HelpTip } from './HelpTip';
import { preferenceError } from './PreferencesDialog';
import { VisualSettingsPanel } from './VisualSettingsPanel';

const nameOf = (file: string | null) => file?.split(/[\\/]/).at(-1);
type Animation = 'openingAnimation' | 'closingAnimation';
export type PresentationAsset = 'logo' | 'titleBackground' | Animation;
const labelOf = (value: string) => value.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');

function NumberField({ name, value, min, max, step = 1, change, hint }: {
  name: string; value: number; min: number; max: number; step?: number; change(value: number): void; hint?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  return <div className="field-label">
    <div className="row"><label htmlFor={id}>{name}</label>{hint && <HelpTip label={name}>{hint}</HelpTip>}</div>
    <input id={id} type="number" min={min} max={max} step={step} value={draft ?? value}
      onChange={event => setDraft(event.target.value)}
      onBlur={event => {
        if (Number.isFinite(event.target.valueAsNumber)) change(Math.min(max, Math.max(min, event.target.valueAsNumber)));
        setDraft(undefined);
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  </div>;
}

function ColorField({ label, value, change, allowAlpha = false }: {
  label: string; value: string; change(value: string, opacity?: number): void; allowAlpha?: boolean;
}) {
  const [draft, setDraft] = useState<string>();
  return <div className="field-label">{label}
    <div className="color-control">
      <input type="color" aria-label={label} value={value} onChange={event => change(event.target.value)} />
      <input type="text" aria-label={label + ' hex code'} value={draft ?? value} maxLength={allowAlpha ? 9 : 7}
        onChange={event => setDraft(event.target.value)}
        onBlur={event => {
          const hex = event.target.value;
          if (/^#[0-9a-f]{6}$/i.test(hex)) change(hex);
          else if (allowAlpha && /^#[0-9a-f]{8}$/i.test(hex)) change(hex.slice(0, 7), Number.parseInt(hex.slice(7), 16) / 255);
          setDraft(undefined);
        }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </div>
  </div>;
}

function Transitions({ value, change }: {
  value: Pick<VideoAnimation, 'enter' | 'exit' | 'transitionDuration'>;
  change(update: Partial<typeof value>): void;
}) {
  return <div className="presentation-fields">
    {(['enter', 'exit'] as const).map(key => <label key={key} className="field-label">{key === 'enter' ? 'Entrance' : 'Exit'}
      <select value={value[key]} onChange={event => change({ [key]: event.target.value as VideoTransition })}>
        {videoTransitions.map(transition => <option key={transition} value={transition}>{labelOf(transition)}</option>)}
      </select>
    </label>)}
    <NumberField name="Transition Seconds" value={value.transitionDuration} min={0} max={5} step={0.05}
      change={transitionDuration => change({ transitionDuration })} />
  </div>;
}

function PresentationSection({ title, children, expanded }: { title: string; children: ReactNode; expanded?: boolean }) {
  return <details className="workspace-details" open={expanded}>
    <summary>{title}</summary>
    <div className="stack detail-content">{children}</div>
  </details>;
}

export function VideoPresentationDialog({ value, change, save, close, pick, preview, songTitle, artist, titleDefault, missing }: {
  value: VideoPresentation; change(value: VideoPresentation): void; save(): void; close(): void;
  pick(asset: PresentationAsset): Promise<void>; preview: ReactNode; songTitle: string; artist: string;
  titleDefault(value: TitleCardStyle): void; missing: boolean;
}) {
  const [section, setSection] = useState<'title' | 'logo' | 'clips' | 'preview'>('title');
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const [fonts, setFonts] = useState<CustomLyricFont[]>([]);
  useEffect(() => {
    let active = true;
    void window.studio.listLyricFonts().then(items => { if (active) setFonts(items); })
      .catch(cause => { if (active) setError(preferenceError(cause)); });
    return () => { active = false; };
  }, []);
  const { titleCard, logo } = value;
  const customFonts = [...new Map([...fonts, ...(titleCard.footerCustomFont ? [titleCard.footerCustomFont] : [])]
    .map(font => [font.path, font])).values()];
  const footerFont = titleCard.footerCustomFont?.path ?? titleCard.footerFont;
  const title = (update: Partial<typeof titleCard>) => change(normalizeVideoPresentation({ ...value, titleCard: { ...titleCard, ...update } }));
  const logoStyle = (update: Partial<typeof logo>) => change(normalizeVideoPresentation({ ...value, logo: { ...logo, ...update } }));
  const animation = (key: Animation, update: Partial<VideoAnimation>) =>
    change(normalizeVideoPresentation({ ...value, [key]: { ...value[key], ...update } }));
  const choose = async (asset: PresentationAsset) => {
    setPicking(true); setError('');
    try { await pick(asset); }
    catch (cause) { setError(preferenceError(cause)); }
    finally { setPicking(false); }
  };
  const addFooterFont = async () => {
    setPicking(true); setError('');
    try {
      const font = await window.studio.addLyricFont();
      if (!font) return;
      setFonts(current => [...current.filter(item => item.path !== font.path), font]);
      title({ footerFont: 'custom', footerCustomFont: font });
    } catch (cause) { setError(preferenceError(cause)); }
    finally { setPicking(false); }
  };

  return <VisualSettingsPanel title="Video Presentation" busy={picking} onSave={save} onCancel={close}>
    <nav className="preferences-nav toolbar" aria-label="Video presentation sections">
      {([['title', 'Title Screens'], ['logo', 'Overlay Logo'], ['clips', 'Animations'], ['preview', 'Preview Video']] as const)
        .map(([id, label]) => <button type="button" key={id} aria-pressed={section === id} disabled={picking} onClick={() => setSection(id)}>{label}</button>)}
    </nav>
    {error && <p role="alert" className="error">{error}</p>}
    {missing && <p className="error" role="status">A presentation file is missing. Restore it or select a replacement.</p>}
    {section === 'title' && <div className="stack">
      <TitlePresetControls value={titleCard} onChange={next => change({ ...value, titleCard: next })} onDefaultSaved={titleDefault} />
      <div className="settings-group">
        <label className="row"><input type="checkbox" checked={titleCard.enabled} onChange={event => title({ enabled: event.target.checked })} /> Show Title Screens</label>
        <div className="presentation-fields">
          <label className="field-label">Placement<select value={titleCard.placement} onChange={event => title({ placement: event.target.value as typeof titleCard.placement })}>
            <option value="both">Opening and Closing</option><option value="opening">Opening Only</option><option value="closing">Closing Only</option>
          </select></label>
          <NumberField name="Display Seconds" value={titleCard.duration} min={1} max={60} step={0.1} change={duration => title({ duration })} />
        </div>
        <div className="presentation-fields">
          <label className="field-label">Title<input maxLength={200} placeholder={songTitle || 'Song title'} value={titleCard.title} onChange={event => title({ title: event.target.value })} /></label>
          <label className="field-label">Subtitle<input maxLength={200} placeholder={artist || 'Artist'} value={titleCard.subtitle} onChange={event => title({ subtitle: event.target.value })} /></label>
        </div>
      </div>
      <PresentationSection title="Text Style & Layout">
        <div className="presentation-fields">
          <label className="field-label">Text Alignment<select value={titleCard.align} onChange={event => title({ align: event.target.value as typeof titleCard.align })}>
            <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
          </select></label>
          <label className="field-label">Font<select value={titleCard.font} onChange={event => title({ font: event.target.value as typeof titleCard.font })}>
            <option value="lyrics">Match Lyric Font</option><option value="sans">Sans Serif</option><option value="serif">Serif</option><option value="mono">Monospace</option>
          </select></label>
          <NumberField name="Title Size" value={titleCard.titleSize} min={24} max={250} change={titleSize => title({ titleSize })} />
          <NumberField name="Subtitle Size" value={titleCard.subtitleSize} min={14} max={150} change={subtitleSize => title({ subtitleSize })} />
          <NumberField name="Vertical Position (%)" value={titleCard.vertical} min={15} max={85} change={vertical => title({ vertical })} />
          <ColorField label="Title Color" value={titleCard.textColor} change={textColor => title({ textColor })} />
          <ColorField label="Subtitle Color" value={titleCard.subtitleColor} change={subtitleColor => title({ subtitleColor })} />
        </div>
        <label className="row"><input type="checkbox" checked={titleCard.allCaps} onChange={event => title({ allCaps: event.target.checked })} /> All Caps</label>
      </PresentationSection>
      <PresentationSection title="Title Screen Background">
        <div className="presentation-fields">
          <label className="field-label">Source<select value={titleCard.backgroundSource} onChange={event => title({ backgroundSource: event.target.value as TitleCardStyle['backgroundSource'] })}>
            <option value="song">Use Main Backdrop</option><option value="custom">Custom Image or Video</option><option value="solid">Color Only</option>
          </select></label>
          <ColorField label="Tint Color" value={titleCard.backgroundColor} allowAlpha change={(backgroundColor, backgroundOpacity) =>
            title({ backgroundColor, ...(backgroundOpacity === undefined ? {} : { backgroundOpacity }) })} />
          <NumberField name="Tint Opacity (%)" value={Math.round(titleCard.backgroundOpacity * 1000) / 10} min={0} max={100} step={.1} change={opacity => title({ backgroundOpacity: opacity / 100 })}
            hint="Set 0% to show the backdrop and 100% for solid color. The hex field also accepts #RRGGBBAA." />
        </div>
        {titleCard.backgroundSource === 'custom' && <div className="toolbar">
          <button type="button" disabled={picking} onClick={() => void choose('titleBackground')}>{titleCard.backgroundPath ? 'Change Backdrop…' : 'Choose Backdrop…'}</button>
          {titleCard.backgroundPath && <>
            <span className="muted" title={titleCard.backgroundPath}>{nameOf(titleCard.backgroundPath)}</span>
            <button type="button" disabled={picking} onClick={() => title({ backgroundPath: null })}>Remove</button>
            <label className="row"><input type="checkbox" checked={titleCard.backgroundLoop} onChange={event => title({ backgroundLoop: event.target.checked })} /> Loop Video</label>
          </>}
        </div>}
      </PresentationSection>
      <PresentationSection title="Footer">
        <label className="field-label">Footer Text<input placeholder="Optional credit" value={titleCard.footer} maxLength={200}
          onChange={event => title({ footer: event.target.value })} /></label>
        <div className="presentation-fields">
          <label className="field-label">Footer Font<select value={footerFont} onChange={event => {
            const picked = customFonts.find(font => font.path === event.target.value);
            title(picked ? { footerFont: 'custom', footerCustomFont: picked } : { footerFont: event.target.value as TitleCardStyle['footerFont'] });
          }}>
            <option value="lyrics">Match Lyric Font</option>
            {Object.entries(lyricFonts).map(([id, font]) => <option key={id} value={id}>{font.label}</option>)}
            {!!customFonts.length && <optgroup label="Custom Fonts">{customFonts.map(font => <option key={font.path} value={font.path}>{font.family}</option>)}</optgroup>}
          </select></label>
          <NumberField name="Footer Size" value={titleCard.footerSize} min={14} max={100} change={footerSize => title({ footerSize })} />
          <ColorField label="Footer Color" value={titleCard.footerColor} change={footerColor => title({ footerColor })} />
        </div>
        <div className="toolbar"><button type="button" disabled={picking} onClick={() => void addFooterFont()}>Add Font…</button></div>
      </PresentationSection>
      <PresentationSection title="Transitions"><Transitions value={titleCard} change={title} /></PresentationSection>
    </div>}
    {section === 'logo' && <div className="stack">
      <div className="toolbar">
        <button type="button" disabled={picking} onClick={() => void choose('logo')}>{logo.path ? 'Change Logo…' : 'Choose Logo…'}</button>
        {logo.path && <><span className="muted" title={logo.path}>{nameOf(logo.path)}</span><button type="button" disabled={picking} onClick={() => logoStyle({ path: null })}>Remove</button></>}
      </div>
      <div className="presentation-fields">
        <label className="field-label">Corner<select value={logo.corner} onChange={event => logoStyle({ corner: event.target.value as typeof logo.corner })}>
          {logoCorners.map(corner => <option key={corner} value={corner}>{labelOf(corner)}</option>)}
        </select></label>
        <NumberField name="Width (% of frame)" value={logo.width} min={2} max={70} change={width => logoStyle({ width })} />
        <NumberField name="Horizontal Margin (%)" value={logo.marginX} min={-logoMarginLimit} max={logoMarginLimit} step={0.1}
          change={marginX => logoStyle({ marginX })} hint="Use a negative margin to move part of the logo outside the selected edge." />
        <NumberField name="Vertical Margin (%)" value={logo.marginY} min={-logoMarginLimit} max={logoMarginLimit} step={0.1}
          change={marginY => logoStyle({ marginY })} />
        <NumberField name="Opacity (%)" value={logo.opacity * 100} min={0} max={100} change={opacity => logoStyle({ opacity: opacity / 100 })} />
      </div>
      <label className="row"><input type="checkbox" checked={logo.showOnAnimations}
        onChange={event => logoStyle({ showOnAnimations: event.target.checked })} /> Show on Opening and Closing Animations</label>
    </div>}
    {section === 'clips' && <div className="stack">
      {(['openingAnimation', 'closingAnimation'] as const).map(key => {
        const clip = value[key];
        return <PresentationSection title={key === 'openingAnimation' ? 'Opening Animation' : 'Closing Animation'} key={key}
          expanded={key === 'openingAnimation'}>
          <div className="toolbar">
            <button type="button" disabled={picking} onClick={() => void choose(key)}>{clip.path ? 'Change Video…' : 'Choose Video…'}</button>
            {clip.path && <><span className="muted" title={clip.path}>{nameOf(clip.path)}</span>
              <button type="button" disabled={picking} onClick={() => animation(key, { path: null, duration: 0 })}>Remove</button></>}
            {key === 'closingAnimation' && value.openingAnimation.path && !clip.path && <button type="button" disabled={picking}
              onClick={() => animation(key, { path: value.openingAnimation.path, duration: value.openingAnimation.duration })}>Use Opening Video</button>}
          </div>
          <div className="presentation-fields">
            <NumberField name="Playback Speed (×)" value={clip.speed} min={0.25} max={4} step={0.05} change={speed => animation(key, { speed })} />
            <label className="row"><input type="checkbox" checked={clip.muted} onChange={event => animation(key, { muted: event.target.checked })} /> Remove Animation Audio</label>
          </div>
          <Transitions value={clip} change={update => animation(key, update)} />
        </PresentationSection>;
      })}
    </div>}
    {section === 'preview' && preview}
  </VisualSettingsPanel>;
}
