import { useId, type ReactNode } from 'react';
import { appearanceSectionLabel, type AppearanceSectionId } from './appearance-sections';

export function AppearanceDisclosure<Section extends AppearanceSectionId>({ value, section, changeSection, children }: {
  value: Section; section: Section | null; changeSection(value: Section | null): void; children: ReactNode;
}) {
  const id = useId();
  const open = section === value;
  return <section className="appearance-disclosure" data-open={open}>
    <h3>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={event => {
        const summary = event.currentTarget;
        changeSection(open ? null : value);
        if (open) return;
        requestAnimationFrame(() => {
          const viewport = summary.closest<HTMLElement>('.visual-settings-content');
          if (!viewport) return;
          const panel = viewport.getBoundingClientRect();
          const button = summary.getBoundingClientRect();
          if (panel.bottom - button.bottom < 120) viewport.scrollTop += button.top - panel.top - 8;
        });
      }}>
        <span className="appearance-disclosure-caret" aria-hidden="true">›</span>
        {appearanceSectionLabel(value)}
      </button>
    </h3>
    <div id={id} hidden={!open}><div className="stack appearance-disclosure-content">{children}</div></div>
  </section>;
}
