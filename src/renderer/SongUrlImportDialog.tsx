import { useEffect, useRef, useState, type FormEvent } from 'react';
import { preferenceError } from './PreferencesDialog';

type Props = {
  preserveDraft: boolean;
  close(): void;
  openImported(result: StudioSongImport): Promise<void>;
};

export function SongUrlImportDialog({ preserveDraft, close, openImported }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const job = useRef('');
  const [url, setUrl] = useState('');
  const [folder, setFolder] = useState('');
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [choosingFolder, setChoosingFolder] = useState(false);
  const [pending, setPending] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState<StudioSongImport | null>(null);

  useEffect(() => {
    const element = dialog.current;
    const unsubscribe = window.studio.onSongImportProgress(progress => {
      if (progress.job === job.current) setMessage(progress.message);
    });
    element?.showModal();
    urlInput.current?.focus();
    return () => {
      unsubscribe();
      if (job.current) void window.studio.cancelSongImport(job.current).catch(() => {});
      element?.close();
    };
  }, []);

  useEffect(() => {
    if (pending) cancelButton.current?.focus();
  }, [pending]);

  async function chooseFolder() {
    setChoosingFolder(true);
    setError('');
    try {
      const selected = await window.studio.chooseSongImportFolder();
      if (selected) setFolder(selected);
    } catch (cause) { setError(preferenceError(cause)); }
    finally { setChoosingFolder(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || choosingFolder) return;
    const recording = url.trim();
    if (!completed && (!folder || !/^https?:\/\//i.test(recording))) {
      setError('Enter an HTTP or HTTPS recording URL and choose a save folder.');
      return;
    }
    setPending(true);
    setError('');
    setMessage(completed ? 'Opening the imported song…' : 'Checking the recording…');
    try {
      let result = completed;
      if (!result) {
        job.current = crypto.randomUUID();
        result = await window.studio.importSongFromUrl({ job: job.current, url: recording, parentDirectory: folder,
          artist: artist.trim() || undefined, title: title.trim() || undefined });
        job.current = '';
        if (!result) { setMessage('Import canceled.'); return; }
        // Retry loading the saved project without downloading the recording again.
        setCompleted(result);
      }
      setMessage('Opening the imported song…');
      await openImported(result);
      close();
    } catch (cause) {
      setError(preferenceError(cause));
      setMessage('');
    } finally {
      job.current = '';
      setCanceling(false);
      setPending(false);
    }
  }

  function cancel() {
    if (!pending) { if (!choosingFolder) close(); return; }
    if (!job.current || canceling) return;
    setCanceling(true);
    setMessage('Canceling import…');
    void window.studio.cancelSongImport(job.current).catch(cause => {
      setError(preferenceError(cause));
      setCanceling(false);
    });
  }

  return <dialog ref={dialog} className="settings-card song-url-import" aria-labelledby="song-url-import-title"
    onCancel={event => { event.preventDefault(); cancel(); }}>
    <h2 id="song-url-import-title">Import Song from URL</h2>
    <form className="stack" onSubmit={event => void submit(event)}>
      {!completed && <>
        <label className="field-label">Recording URL
          <input ref={urlInput} type="url" value={url} onChange={event => setUrl(event.target.value)}
            placeholder="https://…" disabled={pending} required maxLength={8192} spellCheck={false} />
        </label>
        <div className="song-import-folder">
          <div className="field-label">
            <span id="song-url-import-folder">Save to</span>
            <output aria-labelledby="song-url-import-folder" title={folder}>{folder || 'Choose a folder'}</output>
          </div>
          <button type="button" onClick={() => void chooseFolder()} disabled={pending || choosingFolder}>Choose Folder…</button>
        </div>
        <details className="song-import-details">
          <summary>Song details <span className="muted">(optional)</span></summary>
          <div className="project-fields">
            <label className="field-label">Artist<input value={artist} disabled={pending} maxLength={300}
              onChange={event => setArtist(event.target.value)} /></label>
            <label className="field-label">Song title<input value={title} disabled={pending} maxLength={300}
              onChange={event => setTitle(event.target.value)} /></label>
          </div>
        </details>
        <p className="muted song-import-note">KaraStudio saves the WAV and editable project together in a new folder.</p>
      </>}
      {completed && !pending && <p className="muted">Project saved at <span className="song-import-path">{completed.file}</span></p>}
      {preserveDraft && <p className="muted song-import-note">Unsaved edits are kept in Project Recovery.</p>}
      {pending && <progress aria-label="Import progress" />}
      {message && <p className="song-import-note" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="song-import-actions">
        <button type="button" ref={cancelButton} disabled={choosingFolder || canceling || (pending && Boolean(completed))}
          onClick={cancel}>{pending ? 'Cancel Import' : completed ? 'Close' : 'Cancel'}</button>
        <button className="primary" type="submit" disabled={pending || choosingFolder || (!completed && (!url.trim() || !folder))}>
          {completed ? 'Open Project' : 'Import & Open Project'}
        </button>
      </div>
    </form>
  </dialog>;
}
