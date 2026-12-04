import { useEffect, useState } from 'react';
import type { AppearanceKind, AppearanceLibrary, AppearanceStyles } from '../domain/appearance-presets';
import type { TitleCardStyle } from '../domain/video-presentation';
import { HelpTip } from './HelpTip';
import { preferenceError } from './PreferencesDialog';

export function AppearancePresetControls<K extends AppearanceKind>({ kind, value, onChange, onDefaultSaved, restoreStyle }: {
  kind: K;
  value: AppearanceStyles[K];
  onChange(value: AppearanceStyles[K]): void;
  onDefaultSaved?(value: AppearanceStyles[K]): void;
  restoreStyle?(value: AppearanceStyles[K]): void;
}) {
  const presetName = 'presetName' in value ? value.presetName ?? '' : '';
  const memoryKey = 'tpv-studio-selected-preset-' + kind;
  const [library, setLibrary] = useState<AppearanceLibrary<K>>();
  const [id, setId] = useState('');
  const [name, setName] = useState(presetName);
  const [includeFont, setIncludeFont] = useState(true);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void window.studio.listAppearancePresets(kind).then(result => {
      if (!active) return;
      setLibrary(result);
      if (kind !== 'lyrics') {
        const remembered = result.presets.find(item => item.id === localStorage.getItem(memoryKey));
        setId(remembered?.id ?? '');
        setName(remembered?.name ?? '');
        restoreStyle?.(remembered?.style ?? result.defaultStyle);
      }
    }, cause => {
      if (active) setError(preferenceError(cause));
    });
    return () => { active = false; };
  }, [kind, memoryKey, restoreStyle]);

  useEffect(() => {
    if (kind !== 'lyrics') return;
    const rememberedId = localStorage.getItem(memoryKey);
    const preset = library?.presets.find(item => presetName ? item.name === presetName : item.id === rememberedId);
    setName(presetName || preset?.name || '');
    setId(preset?.id ?? '');
  }, [kind, memoryKey, presetName, library]);

  async function run(action: () => Promise<void>) {
    setWorking(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (cause) { setError(preferenceError(cause)); }
    finally { setWorking(false); }
  }

  const selected = library?.presets.find(preset => preset.id === id);
  const hasCustomFont = selected && (('font' in selected.style && selected.style.font === 'custom') || ('footerFont' in selected.style && selected.style.footerFont === 'custom'));
  const disabled = working || !library;
  function apply(style: AppearanceStyles[K], preset: { id: string; name: string }) {
    setId(preset.id);
    setName(preset.name);
    localStorage.setItem(memoryKey, preset.id);
    onChange(kind === 'lyrics' ? { ...style, presetName: preset.name } : style);
  }
  async function save(updateId?: string) {
    const result = await window.studio.saveAppearancePreset({ kind, id: updateId, name, style: value });
    setLibrary(result.library);
    apply(result.preset.style, result.preset);
    setNotice('Saved ' + result.preset.name + '.');
  }

  return <div className="settings-group appearance-presets">
    <div className="row spaced">
      <div className="row"><h3>Presets</h3><HelpTip label="Presets">Save looks to reuse across projects or move them to another computer.</HelpTip></div>
      <div className="row">
        <button type="button" disabled={disabled} onClick={() => {
          if (!library) return;
          localStorage.removeItem(memoryKey);
          setId(''); setName('presetName' in library.defaultStyle ? library.defaultStyle.presetName ?? '' : '');
          onChange(library.defaultStyle);
        }}>Use Default</button>
        <button type="button" disabled={disabled} onClick={() => void run(async () => {
          const result = await window.studio.saveAppearanceDefault({ kind, style: value });
          setLibrary(result);
          if (kind === 'palette') localStorage.removeItem(memoryKey);
          onChange(result.defaultStyle);
          onDefaultSaved?.(result.defaultStyle);
          setNotice('Saved as the default for new projects.');
        })}>Save as Default</button>
      </div>
    </div>
    <div className="row">
      <select aria-label="Appearance preset" disabled={disabled} value={id} onChange={event => {
        const next = event.target.value;
        setId(next);
        setName(library?.presets.find(item => item.id === next)?.name ?? '');
      }}>
        <option value="">Choose a preset…</option>
        {library?.presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
      </select>
      <button type="button" disabled={disabled || !selected} onClick={() => selected && apply(selected.style, selected)}>Apply</button>
      <button type="button" disabled={disabled} onClick={() => void run(async () => {
        const result = await window.studio.importAppearancePreset(kind);
        if (!result) return;
        setLibrary(result.library);
        apply(result.preset.style, result.preset);
        setNotice(result.fontMissing ? 'Imported ' + result.preset.name + ' with a bundled font because the custom font was unavailable.' : 'Imported ' + result.preset.name + '.');
      })}>Import…</button>
      <button type="button" disabled={disabled || !selected} onClick={() => void run(async () => {
        if (selected && await window.studio.exportAppearancePreset({ kind, id, includeFont })) setNotice('Exported ' + selected.name + '.');
      })}>Export…</button>
      {hasCustomFont && <label className="row lyric-caps"><input type="checkbox" checked={includeFont}
        disabled={working} onChange={event => setIncludeFont(event.target.checked)} />Include Font</label>}
    </div>
    <div className="row">
      <input type="text" aria-label="Preset name" placeholder="Preset name" disabled={disabled} maxLength={80}
        value={name} onChange={event => setName(event.target.value)} />
      <button type="button" disabled={disabled || !name.trim()} onClick={() => void run(() => save())}>Save New</button>
      <button type="button" disabled={disabled || !selected || !name.trim()} onClick={() => void run(() => save(id))}>Update Selected</button>
    </div>
    {notice && <div className="muted" role="status">{notice}</div>}
    {error && <div className="error" role="alert">{error}</div>}
  </div>;
}

export function TitlePresetControls({ value, onChange, onDefaultSaved }: {
  value: TitleCardStyle;
  onChange(value: TitleCardStyle): void;
  onDefaultSaved?(value: TitleCardStyle): void;
}) {
  return <AppearancePresetControls kind="title" value={value} onChange={onChange} onDefaultSaved={onDefaultSaved} />;
}
