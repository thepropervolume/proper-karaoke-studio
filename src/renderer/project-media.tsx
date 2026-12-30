/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useRef, useState } from 'react';

type ProjectFileDescription = { id: string; label: string; path: string; fallback?: string };
export type ProjectFileIssue = ProjectFileDescription & (
  { kind: 'audio'; stemId: string } |
  { kind: 'cdg' | 'songBackdrop' | 'lyricFont' | 'footerFont' | 'logo' | 'titleBackground' | 'openingAnimation' | 'closingAnimation' | 'openingAudio' }
);

export function ProjectFilesDialog({ issues, busy, error, locate, close }: {
  issues: ProjectFileIssue[];
  busy: boolean;
  error: string;
  locate(issue: ProjectFileIssue): void;
  close(): void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => { modal.current?.showModal(); }, []);
  return <dialog ref={modal} className="settings-card project-files-dialog" aria-labelledby="project-files-title"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="row spaced">
      <h2 id="project-files-title">Project Files</h2>
      <button type="button" autoFocus disabled={busy} onClick={close}>Close</button>
    </div>
    {issues.length ? <>
      <p className="muted">Use Locate to select the local copy of each unavailable file.</p>
      <ul className="project-file-list">
        {issues.map(issue => <li key={issue.id}>
          <div>
            <strong>{issue.label}</strong>
            <code>{issue.path}</code>
            {issue.fallback && <small className="muted">{issue.fallback}</small>}
          </div>
          <button type="button" aria-label={'Locate ' + issue.label} disabled={busy} onClick={() => locate(issue)}>Locate…</button>
        </li>)}
      </ul>
    </> : <p role="status">All project files located.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </dialog>;
}

type PreviewFontStatus = { path?: string; fallback: string; missing: boolean };
export function useProjectPreviewFont(path: string | undefined, alias: string, fallback: string, revision: number) {
  const [status, setStatus] = useState<PreviewFontStatus>();
  useEffect(() => {
    let current = true;
    let face: FontFace | undefined;
    const loadFallback = () => document.fonts.load(`700 24px "${fallback}"`).catch(() => {});
    async function load() {
      if (!path) {
        await loadFallback();
        if (current) setStatus({ fallback, missing: false });
        return;
      }
      try {
        const { url } = await window.studio.registerLyricFont(path);
        const loaded = await new FontFace(alias, `url("${url}")`, { weight: '700' }).load();
        if (!current) return;
        document.fonts.add(loaded);
        face = loaded;
        setStatus({ path, fallback, missing: false });
      } catch {
        await loadFallback();
        if (current) setStatus({ path, fallback, missing: true });
      }
    }
    void load();
    return () => { current = false; if (face) document.fonts.delete(face); };
  }, [path, alias, fallback, revision]);
  const current = status?.path === path && status?.fallback === fallback ? status : undefined;
  return { family: path && current && !current.missing ? alias : fallback, missing: current?.missing === true, status: current };
}
