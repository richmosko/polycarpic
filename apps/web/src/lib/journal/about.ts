// The (i) after "Corrects JE-n" (POLY-219 D12, DESIGN § Journal entries by hand, Correcting a posted entry): its words, and an outside click that closes it.

/** What the corrected entry is called in the note. */
export type Corrected = 'entry' | 'opening balance' | 'adjustment';

/** The popover's one paragraph after the bold lead "JE-n stays in the books." */
export const aboutText = (jid: string, what: Corrected) =>
  `A posted entry is never edited: it is reversed by a reversal (a reversing entry) and replaced by this corrected ${what} (a correcting entry). ${jid} is then marked Reversed, and the entry’s history shows all three.`;

/** Closes an open (i) popover on a pointer press outside it and outside its button. */
export function outside(node: HTMLElement, close: () => void) {
  const press = (e: PointerEvent) => {
    const t = e.target;
    if (t instanceof Node && !node.contains(t) && !(t instanceof Element && t.closest('.ci-info, .ml-gloss-btn'))) close();
  };
  document.addEventListener('pointerdown', press, true);
  return { destroy: () => document.removeEventListener('pointerdown', press, true) };
}
