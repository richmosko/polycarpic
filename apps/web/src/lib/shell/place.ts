// Placement for a panel positioned absolutely against its parent (DESIGN § Correcting an imported entry, Placement): under the parent when
// it fits below, above it when it does not and fits there; when neither side fits, the side with more room, with the panel capped to it
// and scrolling. Never off screen. A panel the stylesheet makes `position: fixed` (the phone's bottom sheet) is left alone.
export type Side = 'below' | 'above';

const EDGE = 8;

/** The side and the height cap for a panel of `height` against an anchor spanning `top`..`bottom` in a viewport `viewport` tall. */
export function side(height: number, top: number, bottom: number, viewport: number, gap: number): { side: Side; cap: number | null } {
  const below = viewport - bottom - gap - EDGE;
  const above = top - gap - EDGE;
  if (height <= below) return { side: 'below', cap: null };
  if (height <= above) return { side: 'above', cap: null };
  return above > below ? { side: 'above', cap: Math.max(0, above) } : { side: 'below', cap: Math.max(0, below) };
}

export function place(node: HTMLElement, opts: { gap?: number; enabled?: boolean } = {}) {
  let { gap = 6, enabled = true } = opts;
  const fit = () => {
    node.style.removeProperty('top');
    node.style.removeProperty('bottom');
    node.style.removeProperty('max-height');
    node.style.removeProperty('overflow-y');
    node.style.removeProperty('margin-top');
    if (!enabled || getComputedStyle(node).position === 'fixed') return;
    const anchor = node.parentElement;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    const p = side(node.offsetHeight, a.top, a.bottom, window.innerHeight, gap);
    if (p.side === 'above') {
      node.style.top = 'auto';
      node.style.bottom = `calc(100% + ${gap}px)`;
      node.style.marginTop = '0';
    }
    if (p.cap !== null) {
      node.style.maxHeight = `${p.cap}px`;
      node.style.overflowY = 'auto';
    }
  };
  fit();
  // Refit when the content grows or shrinks (a refusal note), not when the cap itself changes the box.
  let natural = node.scrollHeight;
  const seen = new ResizeObserver(() => {
    if (node.scrollHeight === natural) return;
    natural = node.scrollHeight;
    requestAnimationFrame(fit);
  });
  seen.observe(node);
  window.addEventListener('resize', fit);
  return {
    update(next: { gap?: number; enabled?: boolean } = {}) {
      ({ gap = 6, enabled = true } = next);
      fit();
    },
    destroy() {
      seen.disconnect();
      window.removeEventListener('resize', fit);
    },
  };
}
