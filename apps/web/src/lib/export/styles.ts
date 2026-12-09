// The export page's surfaces, from DESIGN's screen.css (.card, .check-result, .fp-panel, .file-picked, .receipt). Tokens only.
export const card = 'border-border bg-card text-card-foreground mb-4 rounded-xl border p-5 max-md:p-4';
export const cardHead = 'mb-4 flex flex-wrap items-center justify-between gap-3 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-1';
/** A card head that carries a badge: the badge stays on the title's row. */
export const cardHeadBadge = 'mb-4 flex flex-wrap items-center justify-between gap-3';
/** The card's main button: full width at 760px and below, a thumb-sized target. */
export const wide = 'max-[760px]:w-full';
export const btnSm = 'border-input text-foreground hover:bg-accent focus-visible:ring-ring inline-flex items-center justify-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium focus-visible:ring-2 focus-visible:outline-none';
export const cardTitle = 'font-heading text-base font-semibold';
export const sub = 'text-muted-foreground text-[13px]';
export const intro = 'text-muted-foreground mb-4 max-w-[64ch] text-sm';
export const mono = 'font-mono [overflow-wrap:anywhere]';
export const btnPrimary = 'bg-primary text-primary-foreground focus-visible:ring-ring inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 max-md:min-h-11';
export const btnOutline = 'border-input text-foreground hover:bg-accent focus-visible:ring-ring inline-flex items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11';
export const btnGhost = 'text-foreground hover:bg-accent focus-visible:ring-ring inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11';
export const action = 'flex flex-wrap items-center justify-between gap-4 [&>span]:max-w-[56ch]';
export const note = 'border-border bg-muted text-muted-foreground mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]';
/** A result block: icon, title, body. The tone sets the border and the fill. */
export const result = 'mt-4 grid grid-cols-[24px_1fr] gap-x-2.5 gap-y-1 rounded-lg border p-4';
export const tone = {
  plain: 'border-border',
  ok: 'border-[color-mix(in_srgb,var(--positive)_35%,var(--card))] bg-[color-mix(in_srgb,var(--positive)_7%,var(--card))] [&>.icon]:text-positive',
  bad: 'border-[color-mix(in_srgb,var(--destructive)_40%,var(--card))] bg-[color-mix(in_srgb,var(--destructive)_6%,var(--card))] [&>.icon]:text-destructive',
  caution: 'border-transparent bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))] text-warning-foreground dark:text-warning',
} as const;
export const resultTitle = 'text-[15px] font-semibold';
export const resultBody = 'col-start-2 flex flex-col gap-2 text-sm [&_p]:m-0';
export const fileRow = 'border-border flex flex-wrap items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm';
