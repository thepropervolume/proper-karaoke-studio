import { useEffect, useId, useState } from 'react';
import { lyricFonts, type CustomLyricFont } from '../domain/lyric-style';
import { logoCorners, logoMarginLimit, normalizeVideoPresentation, videoTransitions, type TitleCardStyle, type VideoAnimation, type VideoPresentation, type VideoTransition } from '../domain/video-presentation';
import { HelpTip } from './HelpTip';
import { preferenceError } from './PreferencesDialog';
import { ColorControl } from './AppearanceColorControl';
import { AppearanceDisclosure } from './AppearanceDisclosure';
import type { AppearanceSectionId } from './appearance-sections';

const nameOf = (file: string | null) => file?.split(/[\\/]/).at(-1);
type Animation = 'openingAnimation' | 'closingAnimation';
export type PresentationAsset = 'logo' | 'titleBackground' | 'openingAudio' | Animation;
const labelOf = (value: string) => value.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');

function NumberField({ name, value, min, max, step = 1, change, hint }: {
  name: string; value: number; min: number; max: number; step?: number; change(value: number): void; hint?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  return <div className="field-label">
    <div className="row"><label htmlFor={id}>{name}</label>{hint && <HelpTip label={name}>{hint}</HelpTip>}</div>
    <input id={id} data-history-edit type="number" min={min} max={max} step={step} value={draft ?? value}
      onChange={event => {
        setDraft(event.target.value);
        const next = event.target.valueAsNumber;
        if (Number.isFinite(next) && next >= min && next <= max && next !== value) change(next);
      }}
      onBlur={event => {
        const next = event.target.valueAsNumber;
        const clamped = Math.min(max, Math.max(min, next));
        if (Number.isFinite(next) && clamped !== value) change(clamped);
        setDraft(undefined);
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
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

function TimingMode({ label, auto, change }: { label: string; auto: boolean; change(auto: boolean): void }) {
  return <div className="timing-mode" role="group" aria-label={label}>
    <span>{label}</span>
    <div>
      <button type="button" aria-pressed={!auto} onClick={() => change(false)}>Fixed</button>
      <button type="button" aria-pressed={auto} onClick={() => change(true)}>Auto</button>
    </div>
  </div>;
}

export function VideoPresentationFields({ value, change, pick, songTitle, artist, missing, section, changeSection }: {
  value: VideoPresentation; change(value: VideoPresentation): void;
  pick(asset: PresentationAsset): Promise<void>; songTitle: string; artist: string;
  missing: boolean; section: AppearanceSectionId | null; changeSection(section: AppearanceSectionId | null): void;
}) {
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const [fonts, setFonts] = useState<CustomLyricFont[]>([]);
  useEffect(() => {
    let active = true;
    void window.studio.listLyricFonts().then(items => { if (active) setFonts(items); })
      .catch(cause => { if (active) setError(preferenceError(cause)); });
    return () => { active = false; };
  }, []);
  const { titleCard, logo, openingAudio } = value;
  const audio = (update: Partial<typeof openingAudio>) => change({ ...value, openingAudio: { ...openingAudio, ...update } });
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

  const disclosure = { section, changeSection };
  return <>
    {error && <p role="alert" className="error">{error}</p>}
    {missing && <p className="error" role="status">A presentation file is missing. Restore it or select a replacement.</p>}
      <AppearanceDisclosure {...disclosure} value="title">
        <label className="row"><input type="checkbox" checked={titleCard.enabled} onChange={event => title({ enabled: event.target.checked })} /> Show Title Screens</label>
        <label className="row" data-tip="Set tempo and key in Song details under Audio Stems or Export.">
          <input type="checkbox" checked={titleCard.showTempoKey} onChange={event => title({ showTempoKey: event.target.checked })} />
          Show tempo and key
        </label>
        <div className="presentation-fields">
          <label className="field-label">Placement<select value={titleCard.placement} onChange={event => title({ placement: event.target.value as typeof titleCard.placement })}>
            <option value="both">Opening and Closing</option><option value="opening">Opening Only</option><option value="closing">Closing Only</option>
          </select></label>
          <TimingMode label="Display time" auto={titleCard.autoDuration} change={autoDuration => title({ autoDuration })} />
        </div>
        {titleCard.autoDuration ? <>
          <div className="presentation-fields timing-bounds">
            <NumberField name="Minimum (s)" value={titleCard.minDuration} min={1} max={titleCard.maxDuration} step={.1}
              change={minDuration => title({ minDuration })} />
            <NumberField name="Maximum (s)" value={titleCard.maxDuration} min={titleCard.minDuration} max={60} step={.1}
              change={maxDuration => title({ maxDuration })} />
          </div>
          <p className="timing-hint">Each title fits the time available before or after the lyrics.</p>
        </> : <NumberField name="Display Seconds" value={titleCard.duration} min={1} max={60} step={0.1} change={duration => title({ duration })} />}
        <div className="presentation-fields">
          <label className="field-label">Title<input data-history-edit maxLength={200} placeholder={songTitle || 'Song title'} value={titleCard.title} onChange={event => title({ title: event.target.value })} /></label>
          <label className="field-label">Subtitle<input data-history-edit maxLength={200} placeholder={artist || 'Artist'} value={titleCard.subtitle} onChange={event => title({ subtitle: event.target.value })} /></label>
        </div>
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="titleText">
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
          <ColorControl label="Title Color" value={titleCard.textColor} change={textColor => title({ textColor })} />
          <ColorControl label="Subtitle Color" value={titleCard.subtitleColor} change={subtitleColor => title({ subtitleColor })} />
        </div>
        <label className="row"><input type="checkbox" checked={titleCard.allCaps} onChange={event => title({ allCaps: event.target.checked })} /> All Caps</label>
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="titleBackground">
        <div className="presentation-fields">
          <label className="field-label">Source<select value={titleCard.backgroundSource} onChange={event => title({ backgroundSource: event.target.value as TitleCardStyle['backgroundSource'] })}>
            <option value="song">Use Main Backdrop</option><option value="custom">Custom Image or Video</option><option value="solid">Color Only</option>
          </select></label>
          <ColorControl label="Tint Color" hint="The tint blends over the title backdrop." value={titleCard.backgroundColor}
            change={backgroundColor => title({ backgroundColor })} />
          <NumberField name="Tint Strength (%)" value={Math.round(titleCard.backgroundOpacity * 1000) / 10}
            min={0} max={100} step={.1} change={opacity => title({ backgroundOpacity: opacity / 100 })}
            hint="Scales the tint’s own opacity." />
        </div>
        {titleCard.backgroundSource === 'custom' && <div className="toolbar">
          <button type="button" disabled={picking} onClick={() => void choose('titleBackground')}
            data-tip="Choose a video or a still image to show behind the title screen.">{titleCard.backgroundPath ? 'Change Backdrop…' : 'Choose Backdrop…'}</button>
          {titleCard.backgroundPath && <>
            <span className="muted" title={titleCard.backgroundPath}>{nameOf(titleCard.backgroundPath)}</span>
            <button type="button" disabled={picking} onClick={() => title({ backgroundPath: null })}>Remove</button>
            <label className="row"><input type="checkbox" checked={titleCard.backgroundLoop} onChange={event => title({ backgroundLoop: event.target.checked })} /> Loop Video</label>
          </>}
        </div>}
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="titleFooter">
        <label className="field-label">Footer Text<input data-history-edit placeholder="Optional credit" value={titleCard.footer} maxLength={200}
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
          <ColorControl label="Footer Color" value={titleCard.footerColor} change={footerColor => title({ footerColor })} />
        </div>
        <div className="toolbar"><button type="button" disabled={picking} onClick={() => void addFooterFont()}>Add Font…</button></div>
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="titleTransitions"><Transitions value={titleCard} change={title} /></AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="logo">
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
      </AppearanceDisclosure>
      <AppearanceDisclosure {...disclosure} value="openingAudio">
        <p className="muted">Opening audio starts on the first video frame. It plays once in the MP4 only.</p>
        <div className="toolbar">
          <button type="button" disabled={picking} onClick={() => void choose('openingAudio')}>
            {openingAudio.path ? 'Change Audio…' : 'Choose Opening Audio…'}
          </button>
          {openingAudio.path && <>
            <span className="muted" title={openingAudio.path}>{nameOf(openingAudio.path)}</span>
            <button type="button" disabled={picking} onClick={() => audio({ path: null })}>Remove</button>
          </>}
        </div>
        {openingAudio.path && <label className="row"><input type="checkbox" checked={openingAudio.overlapSong}
          onChange={event => audio({ overlapSong: event.target.checked })} /> Let opening audio overlap the song</label>}
        <label className="row"><input type="checkbox" checked={openingAudio.fourClicks}
          onChange={event => audio({ fourClicks: event.target.checked })} /> Four clicks before the first lyric</label>
        <p className="muted">MP4 and MP3+G use the song tempo or 120 BPM if unset. Short intros get extra time for the four beats.</p>
      </AppearanceDisclosure>
      {(['openingAnimation', 'closingAnimation'] as const).map(key => {
        const clip = value[key];
        return <AppearanceDisclosure {...disclosure} value={key} key={key}>
          <div className="toolbar">
            <button type="button" disabled={picking} onClick={() => void choose(key)}>{clip.path ? 'Change Video…' : 'Choose Video…'}</button>
            {clip.path && <><span className="muted" title={clip.path}>{nameOf(clip.path)}</span>
              <button type="button" disabled={picking} onClick={() => animation(key, { path: null, duration: 0 })}>Remove</button></>}
            {key === 'closingAnimation' && value.openingAnimation.path && !clip.path && <button type="button" disabled={picking}
              onClick={() => animation(key, { path: value.openingAnimation.path, duration: value.openingAnimation.duration })}>Use Opening Video</button>}
          </div>
          <div className="presentation-fields">
            <TimingMode label="Playback speed" auto={clip.autoSpeed} change={autoSpeed => animation(key, { autoSpeed })} />
            {!clip.autoSpeed && <NumberField name="Playback Speed (×)" value={clip.speed} min={0.25} max={4} step={0.05} change={speed => animation(key, { speed })} />}
          </div>
          {clip.autoSpeed && <>
            <div className="presentation-fields timing-bounds">
              <NumberField name="Minimum (×)" value={clip.minSpeed} min={.25} max={clip.maxSpeed} step={.05}
                change={minSpeed => animation(key, { minSpeed })} />
              <NumberField name="Maximum (×)" value={clip.maxSpeed} min={clip.minSpeed} max={4} step={.05}
                change={maxSpeed => animation(key, { maxSpeed })} />
            </div>
            <p className="timing-hint">The full clip plays faster when the {key === 'openingAnimation' ? 'intro' : 'outro'} is short.</p>
          </>}
            <label className="row"><input type="checkbox" checked={clip.muted} onChange={event => animation(key, { muted: event.target.checked })} /> Remove Animation Audio</label>
          <Transitions value={clip} change={update => animation(key, update)} />
        </AppearanceDisclosure>;
      })}
      <AppearanceDisclosure {...disclosure} value="preview"><p className="muted">Play or scrub the full video in the main preview.</p></AppearanceDisclosure>
    </>;
}
