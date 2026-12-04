import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

export function VisualSettingsPanel({ title, busy, onSave, onCancel, children }: {
  title: string; busy?: boolean; onSave(): void; onCancel(): void; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const previous = document.activeElement;
    heading.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) requestAnimationFrame(() => { if (previous.isConnected) previous.focus(); });
    };
  }, []);

  return <section className="visual-settings-panel" aria-labelledby={id} onKeyDown={event => {
    if (event.key === 'Escape' && !busy && !event.defaultPrevented) { event.stopPropagation(); onCancel(); }
  }}>
    <header><h2 id={id} ref={heading} tabIndex={-1}>{title}</h2></header>
    <div className="visual-settings-content">{children}</div>
    <footer className="row">
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" disabled={busy} onClick={onSave}>Save</button>
    </footer>
  </section>;
}
