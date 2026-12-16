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

export function fitInBox(node: HTMLElement, enabled = true) {
  const GAP = 4;
  const fit = () => {
    for (const p of ['top', 'bottom', 'max-height', 'margin-top'] as const) node.style.removeProperty(p);
    if (!enabled || getComputedStyle(node).position === 'fixed') return;
    const anchor = node.parentElement;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    const box = boxOf(anchor)?.getBoundingClientRect();
    const p = fitIn(node.offsetHeight, a.top, a.bottom, Math.max(0, box?.top ?? 0), Math.min(window.innerHeight, box?.bottom ?? window.innerHeight), GAP);
    if (p.side === 'above') {
      node.style.top = 'auto';
      node.style.bottom = `calc(100% + ${GAP}px)`;
      node.style.marginTop = '0';
    }
    if (p.cap !== null) node.style.maxHeight = `${p.cap}px`;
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
