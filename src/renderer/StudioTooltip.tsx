import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function StudioTooltip() {
  const [tip, setTip] = useState<{ anchor: HTMLElement; text: string }>();
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let hovered: HTMLElement | undefined;
    let focused: HTMLElement | undefined;
    let pressed = false;
    let waiting: number | undefined;
    const target = (node: EventTarget | null) =>
      node instanceof Element ? node.closest<HTMLElement>('[data-tip]:not([data-tip=""])') ?? undefined : undefined;
    const update = () => {
      window.clearTimeout(waiting);
      setTip(undefined);
      const anchor = hovered ?? focused;
      if (!anchor || pressed) return;
      const reveal = () => {
        if (anchor.isConnected && !anchor.closest('[inert]') && anchor.dataset.tip) {
          setTip({ anchor, text: anchor.dataset.tip });
        }
      };
      waiting = window.setTimeout(reveal, hovered ? Number(anchor.dataset.tipDelay ?? 350) : 0);
    };
    const pointer = (event: PointerEvent) => {
      const next = target(event.type === 'pointerout' ? event.relatedTarget : event.target);
      if (next !== hovered) { hovered = next; update(); }
    };
    const focus = (event: FocusEvent) => {
      const node = event.type === 'focusout' ? event.relatedTarget : event.target;
      const next = node instanceof Element && node.matches(':focus-visible') ? target(node) : undefined;
      if (next !== focused) { focused = next; update(); }
    };
    const down = () => { pressed = true; update(); };
    const up = () => { pressed = false; update(); };
    const clear = () => {
      pressed = false; hovered = undefined; focused = undefined; update();
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') clear(); };
    document.addEventListener('pointerover', pointer);
    document.addEventListener('pointerout', pointer);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', focus);
    document.addEventListener('keydown', key);
    window.addEventListener('blur', clear);
    return () => {
      window.clearTimeout(waiting);
      document.removeEventListener('pointerover', pointer);
      document.removeEventListener('pointerout', pointer);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', focus);
      document.removeEventListener('keydown', key);
      window.removeEventListener('blur', clear);
    };
  }, []);

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!tip || !element) return;
    const margin = 8;
    const place = () => {
      const rect = tip.anchor.getBoundingClientRect();
      if (!tip.anchor.isConnected || !rect.width || !rect.height || tip.anchor.closest('[inert]')) {
        setTip(undefined);
        return;
      }
      const width = element.offsetWidth, height = element.offsetHeight;
      const x = rect.left + (rect.width - width) / 2;
      const below = rect.bottom + margin;
      const y = below + height <= window.innerHeight - margin ? below : rect.top - height - margin;
      element.style.left = Math.max(margin, Math.min(x, window.innerWidth - width - margin)) + 'px';
      element.style.top = Math.max(margin, Math.min(y, window.innerHeight - height - margin)) + 'px';
    };
    place();
    const changes = new MutationObserver(() => {
      const { tip: next } = tip.anchor.dataset;
      setTip(next ? { anchor: tip.anchor, text: next } : undefined);
    });
    changes.observe(tip.anchor, { attributes: true, attributeFilter: ['data-tip'] });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      changes.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [tip]);

  return tip ? <div className="studio-tooltip" data-multiline={tip.text.includes('\n')} ref={bubble} role="tooltip">{tip.text}</div> : null;
}
