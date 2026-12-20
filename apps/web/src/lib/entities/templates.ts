// The chart template chooser in New entity (POLY-209 ruling §6; DESIGN § Chart templates; styled-screens/chart-templates.html).
// Pure: the words, which template a type starts on, the count lines, the toasts and the copy refusals. Typographic quotes, as drawn.
import { TYPE_INFO, type CreatableType } from './copy';

export type TemplateKey = 'person' | 'trust' | 'corporation' | 'bare';
export const TEMPLATE_KEYS: readonly TemplateKey[] = ['person', 'trust', 'corporation', 'bare'];
/** A built-in template as the server reads it: its counts, whether every other account is under Equity, and the types it suggests. */
export type Template = { key: TemplateKey; categories: number; others: number; othersEquity: boolean; suggests: readonly string[] };
/** An entity whose chart the person may copy (owner or manager): its copyable counts. */
export type CopySource = { id: string; name: string; type: string; categories: number; others: number };
export type Choice = { kind: 'template'; key: TemplateKey } | { kind: 'copy'; id: string };

export const TEMPLATE_NAMES: Record<TemplateKey, string> = { person: 'Person and household', trust: 'Trust', corporation: 'Corporation', bare: 'Bare groups only' };
/** Each type's own template (spec: Person and Household → Person and household; Trust → Trust; Business → Corporation; Holding → Bare groups only). */
export const OWN_TEMPLATE: Record<CreatableType, TemplateKey> = { person: 'person', household: 'person', trust: 'trust', business: 'corporation', holding: 'bare' };

/** The type's own template: the server's `suggests` when it names the type, else the spec's map. */
export const ownTemplate = (type: CreatableType, templates: readonly Template[]): TemplateKey => templates.find((t) => t.suggests.includes(type))?.key ?? OWN_TEMPLATE[type];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cats = (n: number) => plural(n, 'category', 'categories');
const othersWord = (t: Pick<Template, 'others' | 'othersEquity'>) => (t.othersEquity ? plural(t.others, 'equity account', 'equity accounts') : plural(t.others, 'balance-sheet account', 'balance-sheet accounts'));
const typeLabel = (type: string) => (Object.hasOwn(TYPE_INFO, type) ? TYPE_INFO[type as CreatableType].label : type);
/** "it" until the person has typed a name. */
const nameOr = (name: string) => name.trim() || 'it';

export const TPL_COPY = {
  label: 'Chart of accounts template',
  builtIn: 'Built in',
  copyHead: 'Copy the chart of an entity you manage',
  suggested: (type: CreatableType) => `Suggested for a ${TYPE_INFO[type].label}`,
  helpTemplate: 'The categories it starts with, and the few balance-sheet accounts that go with them. They’re copied in when you create it; change them on its Chart of accounts any time.',
  helpCopy: 'Copied when you create it. After that the two charts are separate: a change to one never reaches the other.',
  helpHolding: 'There’s no template for a Holding. It starts with the five classes and the four category groups; add categories on its Chart of accounts.',
  previewTemplate: (key: TemplateKey) => `Preview ${TEMPLATE_NAMES[key]}`,
  previewCopy: 'Preview the copy',
  caution: (key: TemplateKey, type: CreatableType, name: string) =>
    `${TEMPLATE_NAMES[key]} isn’t the template suggested for a ${TYPE_INFO[type].label}. Use it if it fits: nothing is added until you create ${nameOr(name)}, and its accounts can be changed after.`,
  cautionCorp: 'Its groups take the Corporation’s names, such as Operating expenses.',
  copyNote: (source: string) => `Copies ${source}’s active accounts as they are, with their numbers, names, tax treatments and group names. Not copied: custodial accounts, inactive accounts, balances, entries, rules and bank-category mappings.`,
  copyOf: (source: string) => `Copy of ${source}`,
  nothingToCopy: 'Nothing to copy: no categories or accounts added yet',
  creating: 'Creating…',
  notCreated: 'Not created',
  openChart: 'Open its chart',
  previewNothingAdded: 'Nothing is added until you create it.',
  previewNothingCopied: 'Nothing is copied until you create it.',
  previewFoot: 'Retained earnings and this year’s net income are worked out from the books; they’re never accounts.',
  previewFootCopy: 'Not copied: custodial accounts, inactive accounts, balances, entries, rules and bank-category mappings.',
  previewLoading: 'Loading accounts',
  /** The read behind Preview failed (spec @ 4fa905c4). */
  previewFailed: 'The accounts couldn’t be read. Go back and try again.',
  back: 'Back',
  use: 'Use this template',
} as const;

/** A template's count line (the field's second line and its option): "49 categories, 6 equity accounts"; bare, "No categories: Income and the three expense groups, empty". */
export function templateCounts(t: Template): string {
  if (t.categories === 0 && t.others === 0) return 'No categories: Income and the three expense groups, empty';
  return t.others === 0 ? cats(t.categories) : `${cats(t.categories)}, ${othersWord(t)}`;
}

/** A copy source's option line: "Trust · 50 categories, 7 other accounts"; nothing copyable, the muted reason. */
export function sourceLine(s: CopySource): string {
  if (s.categories + s.others === 0) return `${typeLabel(s.type)} · ${TPL_COPY.nothingToCopy}`;
  return `${typeLabel(s.type)} · ${s.others === 0 ? cats(s.categories) : `${cats(s.categories)}, ${plural(s.others, 'other account', 'other accounts')}`}`;
}
export const canCopy = (s: CopySource): boolean => s.categories + s.others > 0;

/** The field's second line for a chosen copy: "64 categories, 6 other accounts, as they are when you create it". */
export const copyCounts = (s: CopySource): string => `${s.others === 0 ? cats(s.categories) : `${cats(s.categories)}, ${plural(s.others, 'other account', 'other accounts')}`}, as they are when you create it`;

/** The created toast (without its Open its chart action). */
export function createdToast(name: string, choice: { template: Template } | { source: CopySource; categories: number; others: number }): string {
  if ('template' in choice) {
    const t = choice.template;
    // Bare groups only (spec @ 4fa905c4).
    if (t.categories === 0 && t.others === 0) return `Created ${name}. It starts with the four category groups, empty: add categories on its Chart of accounts.`;
    const counts = t.others === 0 ? cats(t.categories) : `${cats(t.categories)} and ${othersWord(t)}`;
    return `Created ${name} with the ${TEMPLATE_NAMES[t.key]} template: ${counts}.`;
  }
  const counts = choice.others === 0 ? cats(choice.categories) : `${cats(choice.categories)} and ${plural(choice.others, 'other account', 'other accounts')}`;
  return `Created ${name} with a copy of ${choice.source.name}’s chart: ${counts}, numbers kept.`;
}

/** Preview's subtitle (drawn #preview-trust, #preview-corp, #preview-copy). `name` is the entity being created. */
export function previewSubtitle(name: string, choice: { template: Template } | { source: CopySource }): string {
  const who = nameOr(name);
  if ('template' in choice) {
    const t = choice.template;
    const head = `What ${who} starts with: ${cats(t.categories)} under Income and the three expense groups`;
    const rest = t.others === 0 ? '.' : t.othersEquity ? `, and ${plural(t.others, 'account', 'accounts')} under Equity.` : `, and ${othersWord(t)}.`;
    const groups = t.key === 'corporation' ? ' Its groups read Operating expenses, Deductible contributions and Non-deductible expenses.' : '';
    return `${head}${rest}${groups} ${TPL_COPY.previewNothingAdded}`;
  }
  const s = choice.source;
  const counts = s.others === 0 ? `${s.categories} active ${s.categories === 1 ? 'category' : 'categories'}` : `${s.categories} active ${s.categories === 1 ? 'category' : 'categories'} and ${plural(s.others, 'balance-sheet account', 'balance-sheet accounts')}`;
  return `What ${who} starts with: ${s.name}’s ${counts}, with their numbers and its group names. ${TPL_COPY.previewNothingCopied}`;
}

export type CopyRefusal = { code: 'copy_source' } | { code: 'copy_too_large'; cap: number } | { code: 'copy_row'; number: string; name: string; reason: string };

/** The words of a copy refusal (spec "Copy refusals" and the `copy_row` table). `source` is the source entity's name as the list showed it. */
export function refusalText(r: CopyRefusal, source: string): string {
  if (r.code === 'copy_source') return `${source}’s chart can’t be copied: it’s no longer there, or you no longer manage it. Nothing was created. Choose another template.`;
  if (r.code === 'copy_too_large') return `${source} has more accounts than can be copied at once (the limit is ${r.cap}). Nothing was created. Choose a built-in template and add the rest by hand.`;
  const row = `${r.number} ${r.name}`;
  switch (r.reason) {
    case 'bad_number':
      return `${row} couldn’t be copied: it differs from the template’s own account at that number, whether it is a contra account or not, so the number can’t be reused. Nothing was created. Choose another template, or change that account in ${source} first.`;
    case 'duplicate':
      return `${row} couldn’t be copied: another account under the same parent already has that name. Nothing was created. Choose another template, or rename one of them in ${source} first.`;
    case 'bad_name':
      return `${row} couldn’t be copied: its name has a hidden character in it. Nothing was created. Choose another template, or rename that account in ${source} first.`;
    default:
      return `${row} couldn’t be copied. Nothing was created. Choose another template, or try again later.`;
  }
}

/** Reads a refusal from a POST /entities answer body; anything else is null (the generic failure). */
export function readRefusal(status: number, body: unknown): CopyRefusal | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (status === 404 && b.code === 'copy_source') return { code: 'copy_source' };
  if (status === 422 && b.code === 'copy_too_large' && typeof b.cap === 'number') return { code: 'copy_too_large', cap: b.cap };
  if (status === 422 && b.code === 'copy_row' && typeof b.number === 'string' && typeof b.name === 'string' && typeof b.reason === 'string') return { code: 'copy_row', number: b.number, name: b.name, reason: b.reason };
  return null;
}
