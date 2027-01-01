import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { appearanceChanged, appearanceSections, type AppearanceBundle, type AppearanceFontSection, type AppearanceLibrary, type AppearanceSection, type AppearanceStyles } from '../domain/appearance-presets';
import type { BrandPalette } from '../domain/brand-palette';
import { HelpTip } from './HelpTip';
import { preferenceError } from './PreferencesDialog';

type Props = {
  kind: 'appearance'; value: AppearanceBundle;
  onChange(value: AppearanceBundle, presetName?: string): Promise<void>;
  onDefaultSaved(value: AppearanceBundle): void;
} | {
  kind: 'palette'; value: BrandPalette;
  onChange(value: BrandPalette): void;
};

type PresetItem = { id: string; name: string };
type TransferOptions = { sections: AppearanceSection[]; fonts: AppearanceFontSection[]; includeMedia?: boolean };
type Transfer = TransferOptions & {
  name: string;
  returnFocus: HTMLButtonElement;
  source: { operation: 'export'; id: string; linkedSections: AppearanceSection[] } | { operation: 'import'; revision: string };
};
export const paletteMemoryKey = 'tpv-studio-selected-preset-palette';
const sectionLabels: Record<AppearanceSection, string> = {
  lyrics: 'Lyric styling, song progress and cues',
  backdrop: 'Song backdrop and looping',
  palette: 'Brand color palette',
  title: 'Title screen styling, backdrop and footer',
  logo: 'Overlay logo',
  openingAnimation: 'Opening animation',
  openingAudio: 'Opening audio and count-in',
  closingAnimation: 'Closing animation',
  videoResolution: 'Video Resolution', videoQuality: 'Video Quality', lyricOffset: 'Lyric Offset',
  stemSeparation: 'Stem Separation', lyricSynchronization: 'Lyric Synchronization', lyricFormatting: 'Lyric Formatting Defaults',
};
const fontLabels: Record<AppearanceFontSection, string> = { lyrics: 'Custom lyric font', title: 'Custom footer font' };
const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();

function getExportOptions(style: AppearanceBundle): TransferOptions {
  const sections = appearanceSections.filter(section => style[section] !== undefined);
  const fonts: AppearanceFontSection[] = [];
  if (style.lyrics?.font === 'custom' && style.lyrics.customFont) fonts.push('lyrics');
  if (style.title?.footerFont === 'custom' && style.title.footerCustomFont) fonts.push('title');
  return { sections, fonts };
}

function PresetTransferDialog({ transfer, working, error, confirm, cancel }: {
  transfer: Transfer; working: boolean; error: string;
  confirm(selection: TransferOptions): void; cancel(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const text = useId();
  const [sections, setSections] = useState(transfer.sections);
  const [fonts, setFonts] = useState(transfer.fonts);
  const [includeMedia, setIncludeMedia] = useState(false);
  const linkedSections = transfer.source.operation === 'export' ? transfer.source.linkedSections : [];
  const hasSelectedMedia = linkedSections.some(section => sections.includes(section));
  const action = transfer.source.operation === 'import' ? 'Import' : 'Export';
  useEffect(() => {
    const modal = dialog.current;
    const returnFocus = transfer.returnFocus;
    modal?.showModal();
    return () => {
      modal?.close();
      requestAnimationFrame(() => {
        if (returnFocus.isConnected) returnFocus.focus();
      });
    };
  }, [transfer.returnFocus]);

  const toggle = <T extends AppearanceSection>(values: T[], section: T, checked: boolean) =>
    checked ? [...values, section] : values.filter(item => item !== section);
  return <dialog ref={dialog} className="settings-card preset-transfer" aria-labelledby={heading} aria-describedby={text}
    onCancel={event => { event.preventDefault(); if (!working) cancel(); }}
    onKeyDown={event => event.stopPropagation()}>
    <h2 id={heading}>{action} Appearance Preset</h2>
    <p id={text}>Choose what to include from <strong>{transfer.name}</strong>.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!working && sections.length) confirm({
        sections, fonts: fonts.filter(section => sections.includes(section)),
        ...(hasSelectedMedia && includeMedia ? { includeMedia: true } : {}),
      });
    }} aria-busy={working}>
      <fieldset className="preset-transfer-options" disabled={working}>
        <legend>Preset contents</legend>
        {transfer.sections.map(section => {
          const enabled = sections.includes(section);
          const font = transfer.fonts.find(option => option === section);
          return <div key={section}>
            <label className="row">
              <input type="checkbox" checked={enabled}
                onChange={event => setSections(toggle(sections, section, event.target.checked))} />
              {sectionLabels[section]}
            </label>
            {font && <label className="row preset-font-option">
              <input type="checkbox" checked={enabled && fonts.includes(font)} disabled={!enabled}
                onChange={event => setFonts(toggle(fonts, font, event.target.checked))} />
              {fontLabels[font]}
            </label>}
          </div>;
        })}
      </fieldset>
      {linkedSections.length > 0 && <div className="row preset-copy-media">
        <label className="row">
          <input type="checkbox" checked={hasSelectedMedia && includeMedia} disabled={!hasSelectedMedia || working}
            onChange={event => setIncludeMedia(event.target.checked)} />
          Copy linked media beside the preset
        </label>
        <HelpTip label="copying preset media">A preset normally saves file paths. Turn this on to copy the selected images and videos into a folder next to the preset.</HelpTip>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row preference-actions">
        <button type="button" disabled={working} onClick={cancel}>Cancel</button>
        <button type="submit" className="primary" disabled={working || !sections.length}>{working ? action + 'ing…' : action + ' Preset'}</button>
      </div>
    </form>
  </dialog>;
}

export function AppearancePresetControls(props: Props) {
  const { kind } = props;
  const presetName = props.kind === 'appearance' ? props.value.lyrics?.presetName ?? '' : '';
  const [library, setLibrary] = useState<AppearanceLibrary<typeof kind>>();
  const [id, setId] = useState('');
  const [name, setName] = useState(presetName);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [transfer, setTransfer] = useState<Transfer>();
  const [transferError, setTransferError] = useState('');
  const mounted = useRef(false);
  const pendingImport = useRef(false);
  const latestProps = useRef(props);
  useLayoutEffect(() => { latestProps.current = props; }, [props]);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void window.studio.listAppearancePresets(kind).then(result => {
      if (!active) return;
      setLibrary(result);
      if (kind === 'palette') {
        const remembered = result.presets.find(item => item.id === localStorage.getItem(paletteMemoryKey));
        setId(remembered?.id ?? '');
        setName(remembered?.name ?? '');
      }
    }, cause => {
      if (active) setError(preferenceError(cause));
    });
    return () => {
      mounted.current = false;
      active = false;
      if (pendingImport.current) void window.studio.cancelAppearancePresetImport().catch(() => {});
    };
  }, [kind]);

  useEffect(() => {
    if (kind !== 'appearance') return;
    const preset = library?.presets.find(item => item.name.toLowerCase() === presetName.toLowerCase());
    setId(preset?.id ?? '');
    setName(preset?.name ?? presetName);
  }, [kind, presetName, library]);

  async function run(action: () => Promise<void>) {
    setWorking(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (cause) { setError(preferenceError(cause)); }
    finally { setWorking(false); }
  }

  const selected = library?.presets.find(preset => preset.id === id);
  const selectedAppearance = selected && !('colors' in selected.style) ? selected.style : undefined;
  const incomplete = props.kind === 'appearance' && selectedAppearance
    && appearanceSections.some(section => selectedAppearance[section] === undefined && props.value[section] !== undefined);
  const disabled = working || !library;
  const takenName = library?.presets.find(preset => nameKey(preset.name) === nameKey(name));
  const styleChanged = Boolean(selected && (props.kind === 'appearance' && selectedAppearance
    ? appearanceChanged(selectedAppearance, props.value)
    : JSON.stringify(selected.style) !== JSON.stringify(props.value)));
  const changed = props.kind === 'appearance' && selected && nameKey(presetName) === nameKey(selected.name) && styleChanged;
  const renamed = selected && name.trim().normalize('NFC') !== selected.name;
  const duplicate = takenName && takenName.id !== selected?.id;
  const saveNewDisabled = disabled || !nameKey(name) || Boolean(takenName);
  const updateDisabled = disabled || !selected || !nameKey(name) || Boolean(duplicate) || (!styleChanged && !renamed && !incomplete);
  async function apply(style: AppearanceStyles[typeof kind], preset?: PresetItem) {
    setId(preset?.id ?? '');
    setName(preset?.name ?? '');
    if (props.kind === 'appearance' && !('colors' in style)) await props.onChange(style, preset?.name);
    if (props.kind === 'palette' && 'colors' in style) {
      if (preset) localStorage.setItem(paletteMemoryKey, preset.id);
      else localStorage.removeItem(paletteMemoryKey);
      props.onChange(style);
    }
  }

  async function save(updateId?: string) {
    const result = await window.studio.saveAppearancePreset({ kind, id: updateId, name, style: props.value });
    if (!mounted.current) return;
    setLibrary(result.library);
    const latest = latestProps.current;
    // Saving can pin fonts or write to disk. A completed write must never
    // apply an older snapshot over newer edits on the appearance draft.
    const editedDuringSave = props.kind === 'appearance' && latest.kind === 'appearance'
      ? appearanceChanged(props.value, latest.value) : JSON.stringify(props.value) !== JSON.stringify(latest.value);
    if (editedDuringSave) {
      setId(result.preset.id);
      setName(result.preset.name);
      if (latest.kind === 'appearance') await latest.onChange({}, result.preset.name);
      else localStorage.setItem(paletteMemoryKey, result.preset.id);
    } else await apply(result.preset.style, result.preset);
    setNotice('Saved ' + result.preset.name + (editedDuringSave ? '. Newer edits are still in the draft.' : '.'));
  }

  async function saveDefault() {
    if (props.kind === 'appearance') {
      const result = await window.studio.saveAppearanceDefault({ kind: props.kind, style: props.value });
      setLibrary(result);
      props.onDefaultSaved(result.defaultStyle);
      setNotice('Saved as the default for new projects.');
    } else {
      const result = await window.studio.saveAppearanceDefault({ kind: props.kind, style: props.value });
      setLibrary(result);
      localStorage.removeItem(paletteMemoryKey);
      const latest = latestProps.current;
      if (mounted.current && latest.kind === 'palette' && JSON.stringify(latest.value) === JSON.stringify(props.value)) {
        latest.onChange(result.defaultStyle);
      }
      setNotice('Saved as the default palette.');
    }
  }

  async function startImport(returnFocus: HTMLButtonElement) {
    if (props.kind === 'palette') {
      const result = await window.studio.importAppearancePreset('palette');
      if (!result) return;
      setLibrary(result.library);
      await apply(result.preset.style, result.preset);
      setNotice('Imported ' + result.preset.name + '.');
      return;
    }
    const result = await window.studio.inspectAppearancePresetImport();
    if (!result) return;
    if (!mounted.current) {
      await window.studio.cancelAppearancePresetImport();
      return;
    }
    pendingImport.current = true;
    setTransferError('');
    setTransfer({ ...result, returnFocus, source: { operation: 'import', revision: result.revision } });
  }

  async function startExport(returnFocus: HTMLButtonElement) {
    if (!selected) return;
    if (props.kind === 'appearance' && !('colors' in selected.style)) {
      setTransferError('');
      const { title, backdrop, logo, openingAnimation, closingAnimation, openingAudio } = selected.style;
      const linkedFiles = { title: title?.backgroundPath, backdrop: backdrop?.backgroundPath,
        logo: logo?.path, openingAudio: openingAudio?.path, openingAnimation: openingAnimation?.path, closingAnimation: closingAnimation?.path };
      const linkedSections = (Object.keys(linkedFiles) as (keyof typeof linkedFiles)[]).filter(section => linkedFiles[section]);
      setTransfer({ ...getExportOptions(selected.style), name: selected.name, returnFocus,
        source: { operation: 'export', id: selected.id, linkedSections } });
    } else if (await window.studio.exportAppearancePreset({ kind: 'palette', id: selected.id, includeFont: false })) {
      setNotice('Exported ' + selected.name + '.');
    }
  }

  async function finishTransfer(selection: TransferOptions) {
    if (!transfer || working) return;
    setWorking(true);
    setTransferError('');
    try {
      if (transfer.source.operation === 'import') {
        const result = await window.studio.finishAppearancePresetImport({ ...selection, revision: transfer.source.revision });
        pendingImport.current = false;
        setLibrary(result.library);
        await apply(result.preset.style, result.preset);
        setNotice('Imported ' + result.preset.name + (result.fontMissing ? ' with a bundled font because the custom font was unavailable.' : '.'));
      } else {
        if (!await window.studio.exportAppearancePreset({ kind: 'appearance', id: transfer.source.id, ...selection })) return;
        setNotice('Exported ' + transfer.name + '.');
      }
      setTransfer(undefined);
    } catch (cause) { setTransferError(preferenceError(cause)); }
    finally { setWorking(false); }
  }

  function cancelTransfer() {
    setTransfer(undefined);
    if (pendingImport.current) {
      pendingImport.current = false;
      void window.studio.cancelAppearancePresetImport().catch(cause => setError(preferenceError(cause)));
    }
  }

  return <div className="settings-group appearance-presets">
    <div className="row spaced">
      <div className="row"><h3>{kind === 'appearance' ? 'Appearance Presets' : 'Palette Presets'}</h3>
        <HelpTip label="Presets">{kind === 'appearance'
          ? 'Save appearance, export options and Audio & Lyrics preferences together. Each project keeps its title and subtitle. Tool paths and credentials stay on this computer.'
          : 'Save palettes to reuse across projects or move them to another computer.'}</HelpTip>
      </div>
      <div className="row">
        <button type="button" disabled={disabled} onClick={() => library && void run(() => apply(library.defaultStyle))}>Use Default</button>
        <button type="button" disabled={disabled} onClick={() => void run(saveDefault)}>Save as Default</button>
      </div>
    </div>
    <div className="appearance-preset-picker">
      <select aria-label={kind === 'appearance' ? 'Appearance preset' : 'Palette preset'} disabled={disabled} value={id} onChange={event => {
        const next = event.target.value;
        setId(next);
        setName(library?.presets.find(item => item.id === next)?.name ?? '');
      }}>
        <option value="">Choose a preset…</option>
        {library?.presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
      </select>
      <button type="button" disabled={disabled || !selected} onClick={() => selected && void run(() => apply(selected.style, selected))}>Apply</button>
      <button type="button" disabled={disabled} onClick={event => {
        const button = event.currentTarget;
        void run(() => startImport(button));
      }}>Import…</button>
      <button type="button" disabled={disabled || !selected} onClick={event => {
        const button = event.currentTarget;
        void run(() => startExport(button));
      }}>Export…</button>
    </div>
    <div className="appearance-preset-editor">
      <input type="text" aria-label="Preset name" placeholder="Preset name" disabled={disabled} maxLength={80}
        className={'appearance-preset-name' + (changed ? ' preset-changed' : '')}
        data-tip={changed ? 'Appearance has changed since this preset was applied.' : undefined}
        value={name} onChange={event => setName(event.target.value)} />
      <span data-tip={takenName ? 'A preset already uses this name. Choose a different name to save a new preset.' : undefined}>
        <button type="button" disabled={saveNewDisabled} onClick={() => void run(() => save())}>Save New</button>
      </span>
      <span data-tip={duplicate ? 'Another preset already uses this name.'
        : selected && !styleChanged && !renamed && !incomplete ? 'The selected preset already matches these settings.' : undefined}>
        <button type="button" disabled={updateDisabled} onClick={() => void run(() => save(id))}>Update Selected</button>
      </span>
    </div>
    {incomplete && <div className="appearance-preset-incomplete muted" role="status">
      This preset contains selected sections. Update it to save all current appearance settings.
    </div>}
    {notice && <div className="muted" role="status">{notice}</div>}
    {error && <div className="error" role="alert">{error}</div>}
    {transfer && <PresetTransferDialog transfer={transfer} working={working} error={transferError}
      confirm={selection => void finishTransfer(selection)} cancel={cancelTransfer} />}
  </div>;
}
