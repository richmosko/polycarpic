// The grouped picker's list stays inside the box that scrolls around it, a dialog's body most often (DESIGN § Chart templates, "The picker, grouped", 0.54.5):
// below its field, above it when there is more room there, and capped to that room so the list scrolls within it. Outside any such box the viewport is the box.
import { side } from '../shell/place';

/** The nearest ancestor that clips or scrolls its content vertically, or null for the viewport. */
export function boxOf(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const y = getComputedStyle(el).overflowY;
    if (y === 'auto' || y === 'scroll' || y === 'hidden') return el;
  }
  return null;
}

/** Room for a panel of `height` around an anchor `top`..`bottom`, inside a box `boxTop`..`boxBottom` (all in viewport pixels). */
export function fitIn(height: number, top: number, bottom: number, boxTop: number, boxBottom: number, gap: number) {
  const p = side(height, top - boxTop, bottom - boxTop, boxBottom - boxTop, gap);
  // Never below about five rows and the search field: in a very short box the list keeps that much and the box scrolls.
  return p.cap === null ? p : { side: p.side, cap: Math.max(p.cap, Math.min(height, MIN_CAP)) };
}

/** About five rows (36px each) plus the search field. */
export const MIN_CAP = 5 * 36 + 40;

/** True when a panel starting at `left` and `width` wide would run past the viewport's right edge (less `margin`): it then aligns to its anchor's right edge. */
export const endsPastRight = (left: number, width: number, viewport: number, margin: number): boolean => left + width > viewport - margin;

/** A dialog's footer that stays in view while its body scrolls: the room under a field ends at its top (POLY-262 design check D1). */
export function footTop(box: HTMLElement | null): number | null {
  const foot = box?.querySelector<HTMLElement>('.je-modal-footer, [data-sticky-foot]');
  if (!foot || getComputedStyle(foot).position !== 'sticky') return null;
  return foot.getBoundingClientRect().top;
}

export function fitInBox(node: HTMLElement, enabled = true) {
  const GAP = 4;
  const fit = () => {
    for (const p of ['top', 'bottom', 'max-height', 'margin-top', 'left', 'right'] as const) node.style.removeProperty(p);
    if (!enabled || getComputedStyle(node).position === 'fixed') return;
    const anchor = node.parentElement;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    const boxEl = boxOf(anchor);
    const box = boxEl?.getBoundingClientRect();
    const foot = footTop(boxEl);
    const bottom = Math.min(window.innerHeight, box?.bottom ?? window.innerHeight, foot ?? Infinity);
    const p = fitIn(node.offsetHeight, a.top, a.bottom, Math.max(0, box?.top ?? 0), bottom, GAP);
    if (p.side === 'above') {
      node.style.top = 'auto';
      node.style.bottom = `calc(100% + ${GAP}px)`;
      node.style.marginTop = '0';
    }
    if (p.cap !== null) node.style.maxHeight = `${p.cap}px`;
    // A list wider than its field (22rem at least) in a right-hand column would run past the page's edge: it aligns to the field's right edge instead.
    const r = node.getBoundingClientRect();
    if (endsPastRight(r.left, r.width, document.documentElement.clientWidth, 8)) {
      node.style.left = 'auto';
      node.style.right = '0';
    }
  };
  fit();
  window.addEventListener('resize', fit);
  // A disclosure opening inside (the picker's "Why" foot) changes the panel's height: fit again, so the list gives up the room.
  node.addEventListener('toggle', fit, true);
  return {
    update(next: boolean) {
      enabled = next;
      fit();
    },
    destroy() {
      window.removeEventListener('resize', fit);
      node.removeEventListener('toggle', fit, true);
    },
  };
}
