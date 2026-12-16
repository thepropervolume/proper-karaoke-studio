import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import './appearance-workspace.css';

export function VisualSettingsPanel({ title, busy, dirty = true, onSave, onCancel, navigation, contentRef, children }: {
  title: string; busy?: boolean; dirty?: boolean; onSave(): void; onCancel(): void; navigation?: ReactNode; contentRef?: RefObject<HTMLDivElement | null>; children: ReactNode;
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
    if (event.key === 'Escape' && dirty && !busy && !event.defaultPrevented) { event.stopPropagation(); onCancel(); }
  }}>
    <header><h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>{navigation}</header>
    <div className="visual-settings-content" ref={contentRef}>{children}</div>
    <footer className="row">
      <span data-tip={dirty ? 'Discard pending appearance changes.' : 'There are no appearance changes to discard.'}>
        <button type="button" disabled={busy || !dirty} onClick={onCancel}>Cancel</button>
      </span>
      <span data-tip={dirty ? 'Apply appearance changes to this project.' : 'There are no appearance changes to apply.'}>
        <button type="button" className="primary" disabled={busy || !dirty} onClick={onSave}>Save</button>
      </span>
    </footer>
  </section>;
}
