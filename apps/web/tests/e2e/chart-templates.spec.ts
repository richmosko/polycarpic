// POLY-209d: the chart template chooser in New entity, Preview, the copy and its refusals, and the chart's Find and disclosures and grouped picker
// (ruling §5, §6; design-system-spec.md § Chart templates; styled-screens/chart-templates.html). Expected texts are the spec's and the drawing's,
// with the app's typographic quotes (’ “ ”), never a builder's. Books are chart-templates-fixtures.ts's. Titles end [red if: <mutation>].
// Hooks: none new (test-seam.md). The field is the combobox labelled "Chart of accounts template"; its options are role option.
// Red before the build: New entity has no template field.
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import { TPL_NAMES, type SeededTpl } from './chart-templates-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/tpl-${who}.json` });
const ids = () => seed<SeededTpl>('chart-templates.json');
const tag = () => String(Date.now()).replace(/\d/g, (d) => 'abcdefghij'[+d]!); // letters only

const FIELD = 'Chart of accounts template';
const HELP = {
  template: 'The categories it starts with, and the few balance-sheet accounts that go with them. They’re copied in when you create it; change them on its Chart of accounts any time.',
  copy: 'Copied when you create it. After that the two charts are separate: a change to one never reaches the other.',
  holding: 'There’s no template for a Holding. It starts with the five classes and the four category groups; add categories on its Chart of accounts.',
};
const OPTIONS = ['Person and household', 'Trust', 'Corporation', 'Bare groups only'];
const PREVIEW_FOOT = 'Retained earnings and this year’s net income are worked out from the books; they’re never accounts.';

const dlg = (page: Page): Locator => page.getByRole('dialog', { name: 'New entity' });
const field = (page: Page): Locator => dlg(page).getByRole('combobox', { name: FIELD });
async function openNew(page: Page, name: string, type: string): Promise<Locator> {
  await page.goto(`${base}/entities`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'New entity', exact: true }).click();
  const d = dlg(page);
  await expect(d).toBeVisible();
  await d.getByLabel('Name', { exact: true }).fill(name);
  await d.getByRole('radio', { name: new RegExp(`^\\s*${type}\\b`) }).click();
  return d;
}
/** The template field's own list (the Tax classification select has options too). */
const tplList = (page: Page) => page.getByRole('listbox', { name: 'Chart of accounts template' });
async function choose(page: Page, option: string | RegExp): Promise<void> {
  await field(page).click();
  await tplList(page).getByRole('option', { name: option }).click();
}
const create = (page: Page) => dlg(page).getByRole('button', { name: 'Create entity', exact: true }).click();
const toast = (page: Page) => page.getByRole('status');
/** Superuser, at the moment of use (never in the seed). */
async function superMust(sql: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(sql, ids().db).rows;
}
const entitiesNamed = async (name: string) => Number((await superMust(`SELECT count(*) FROM public.entity WHERE name = '${name.replace(/'/g, "''")}'`))[0]![0]);

test.describe.configure({ mode: 'default' });

test.describe('the owner, New entity', () => {
  test.use(state('owner'));

  test('the type\'s own template is chosen to start, with "Suggested for a <type>" and the help line (criterion 2)  [red if: a type preselects another template, or the help text differs]', async ({ page }) => {
    const d = await openNew(page, `Pre ${tag()}`, 'Person');
    for (const [type, option] of [['Person', 'Person and household'], ['Household', 'Person and household'], ['Trust', 'Trust'], ['Business', 'Corporation']] as const) {
      await d.getByRole('radio', { name: new RegExp(`^\\s*${type}\\b`) }).click();
      await expect(field(page), type).toContainText(option);
      await expect(d.getByText(`Suggested for a ${type}`, { exact: true }), type).toBeVisible();
      await expect(d.getByText(HELP.template, { exact: true }), type).toBeVisible();
    }
    // Business: every tax classification preselects Corporation.
    for (const tax of await d.getByLabel('Tax classification').locator('option').allTextContents()) {
      await d.getByLabel('Tax classification').selectOption({ label: tax });
      await expect(field(page), tax).toContainText('Corporation');
    }
    await d.getByRole('radio', { name: /^\s*Holding\b/ }).click();
    await expect(field(page)).toContainText('Bare groups only');
    await expect(d.getByText(HELP.holding, { exact: true })).toBeVisible();
  });

  test('a template the person picked survives a change of Type; the field label is the accounting term  [red if: Type overwrites a picked template]', async ({ page }) => {
    const d = await openNew(page, `Keep ${tag()}`, 'Trust');
    await expect(d.getByText(FIELD, { exact: true })).toBeVisible();
    await choose(page, 'Bare groups only');
    await d.getByRole('radio', { name: /^\s*Business\b/ }).click();
    await expect(field(page)).toContainText('Bare groups only');
  });

  test('the open list: Built in (the four, in order), then Copy the chart of an entity you manage: managed entities with counts, the empty one muted and disabled, a viewer seat absent  [red if: an option, its order or a count differs, or a viewer seat is listed]', async ({ page }) => {
    await openNew(page, `List ${tag()}`, 'Trust');
    await field(page).click();
    await expect(page.getByText('Built in', { exact: true })).toBeVisible();
    await expect(page.getByText('Copy the chart of an entity you manage', { exact: true })).toBeVisible();
    const names = (await tplList(page).getByRole('option').allTextContents()).map((t) => t.trim());
    expect(names.slice(0, 4).map((t) => OPTIONS.find((o) => t.startsWith(o)))).toEqual(OPTIONS);
    const source = tplList(page).getByRole('option', { name: new RegExp(`^${TPL_NAMES.source}`) });
    await expect(source).toContainText('Trust · 50 categories, 7 other accounts');
    const empty = tplList(page).getByRole('option', { name: new RegExp(`^${TPL_NAMES.empty}`) });
    await expect(empty).toHaveAttribute('aria-disabled', 'true');
    await expect(empty).toContainText('Nothing to copy: no categories or accounts added yet');
    await expect(tplList(page).getByRole('option', { name: new RegExp(`^${TPL_NAMES.viewed}`) })).toHaveCount(0);
  });

  test('not the type\'s own: the caution note names the template, the type and the name; Corporation adds its group names  [red if: the note is missing or worded otherwise]', async ({ page }) => {
    const name = `Caution ${tag()}`;
    const d = await openNew(page, name, 'Trust');
    await choose(page, /^Corporation/);
    await expect(d).toContainText(`Corporation isn’t the template suggested for a Trust. Use it if it fits: nothing is added until you create ${name}, and its accounts can be changed after.`);
    await expect(d).toContainText('Its groups take the Corporation’s names, such as Operating expenses.');
    await choose(page, /^Bare groups only/);
    await expect(d).toContainText(`Bare groups only isn’t the template suggested for a Trust. Use it if it fits: nothing is added until you create ${name}, and its accounts can be changed after.`);
    await expect(d).not.toContainText('Its groups take the Corporation’s names');
  });

  test('Preview <template>: the wide dialog\'s title, subtitle end, foot line, Back and Use this template  [red if: a text differs or the preview edits]', async ({ page }) => {
    const d = await openNew(page, `Prev ${tag()}`, 'Trust');
    await d.getByRole('button', { name: 'Preview Trust', exact: true }).click();
    const pv = page.getByRole('dialog', { name: 'Trust template' });
    await expect(pv).toBeVisible();
    await expect(pv).toContainText('Nothing is added until you create it.');
    await expect(pv).toContainText(PREVIEW_FOOT);
    await expect(pv.getByRole('menuitem')).toHaveCount(0);
    await expect(pv.getByRole('button', { name: /^Actions/ })).toHaveCount(0);
    await expect(pv.getByRole('button', { name: 'Use this template', exact: true })).toBeVisible();
    // spec @ 4fa905c4: Find in Preview with no match
    await pv.getByRole('searchbox').or(pv.getByPlaceholder('Find an account by name or number')).first().fill('yacht');
    await expect(pv.getByText('No account matches “yacht”. Clear the search to see every account.', { exact: true })).toBeVisible();
    await pv.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(pv).toBeHidden();
    await expect(d).toBeVisible();
  });

  // spec @ 4fa905c4: the Preview read failure. The browser makes both reads (frontend-lead-209), so page.route answers them with a 500.
  test('Preview read failure, template and copy: "The accounts couldn’t be read. Go back and try again."  [red if: the failure shows another text, an empty list, or no dialog]', async ({ page }) => {
    await page.route('**/api/v1/entities/chart-templates/*', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"code":"internal"}' }));
    await page.route('**/api/v1/entities/*/copy-preview', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"code":"internal"}' }));
    const d = await openNew(page, `Fail ${tag()}`, 'Trust');
    await d.getByRole('button', { name: 'Preview Trust', exact: true }).click();
    let pv = page.getByRole('dialog', { name: 'Trust template' });
    await expect(pv.getByText('The accounts couldn’t be read. Go back and try again.', { exact: true })).toBeVisible();
    await pv.getByRole('button', { name: 'Back', exact: true }).click();
    await choose(page, new RegExp(`^${TPL_NAMES.source}`));
    await d.getByRole('button', { name: 'Preview the copy', exact: true }).click(); // spec: the copy's Preview button
    pv = page.getByRole('dialog').filter({ hasText: TPL_NAMES.source }).last();
    await expect(pv.getByText('The accounts couldn’t be read. Go back and try again.', { exact: true })).toBeVisible();
  });

  test('created with the Trust template: the toast names it and its counts, with Open its chart  [red if: the toast text differs]', async ({ page }) => {
    const name = `Made ${tag()}`;
    await openNew(page, name, 'Trust');
    await create(page);
    await expect(toast(page).filter({ hasText: `Created ${name} with the Trust template: 49 categories and 6 equity accounts.` })).toBeVisible();
    await expect(toast(page).getByRole('link', { name: 'Open its chart' }).or(toast(page).getByRole('button', { name: 'Open its chart' }))).toBeVisible();
  });

  test('created with Bare groups only: no Preview link, and the bare toast (spec @ 4fa905c4)  [red if: a Preview is offered for Bare groups, or the toast differs]', async ({ page }) => {
    const name = `Bare ${tag()}`;
    const d = await openNew(page, name, 'Holding');
    await expect(field(page)).toContainText('Bare groups only');
    await expect(d.getByRole('button', { name: /^Preview/ })).toHaveCount(0);
    await create(page);
    await expect(toast(page).filter({ hasText: `Created ${name}. It starts with the four category groups, empty: add categories on its Chart of accounts.` })).toBeVisible();
  });

  test('created with the Corporation template: balance-sheet accounts in the count  [red if: the other accounts are not called balance-sheet accounts]', async ({ page }) => {
    const name = `Corp ${tag()}`;
    await openNew(page, name, 'Business');
    await create(page);
    await expect(toast(page).filter({ hasText: `Created ${name} with the Corporation template: 64 categories and 6 balance-sheet accounts.` })).toBeVisible();
  });

  test('a copy: the note and help line, then the created toast with the copied counts, numbers kept  [red if: a text differs, or custodial accounts are counted]', async ({ page }) => {
    const name = `Copy ${tag()}`;
    const d = await openNew(page, name, 'Trust');
    await choose(page, new RegExp(`^${TPL_NAMES.source}`));
    await expect(d.getByText(HELP.copy, { exact: true })).toBeVisible();
    await expect(d).toContainText(`Copies ${TPL_NAMES.source}’s active accounts as they are, with their numbers, names, tax treatments and group names. Not copied: custodial accounts, inactive accounts, balances, entries, rules and bank-category mappings.`);
    await expect(d.getByRole('button', { name: 'Preview the copy', exact: true })).toBeVisible();
    await create(page);
    await expect(toast(page).filter({ hasText: `Created ${name} with a copy of ${TPL_NAMES.source}’s chart: 50 categories and 7 other accounts, numbers kept.` })).toBeVisible();
  });

  test('copy refused, the source gone after it was chosen: the one copy_source text, Not created, the choice kept, nothing created  [red if: the text tells whether the entity exists, or an entity is made]', async ({ page }) => {
    const name = `Gone ${tag()}`;
    const d = await openNew(page, name, 'Trust');
    await choose(page, new RegExp(`^${TPL_NAMES.gone}`));
    await superMust(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${ids().gone}'`);
    await create(page);
    await expect(d).toContainText('Not created');
    await expect(d).toContainText(`${TPL_NAMES.gone}’s chart can’t be copied: it’s no longer there, or you no longer manage it. Nothing was created. Choose another template.`);
    await expect(field(page)).toContainText(TPL_NAMES.gone);
    expect(await entitiesNamed(name)).toBe(0);
  });

  test('copy refused over the cap: the limit is 500, Not created, nothing created  [red if: the cap text or number differs, or an entity is made]', async ({ page }) => {
    const name = `Big ${tag()}`;
    const d = await openNew(page, name, 'Holding');
    await choose(page, new RegExp(`^${TPL_NAMES.big}`));
    await create(page);
    await expect(d).toContainText('Not created');
    await expect(d).toContainText(`${TPL_NAMES.big} has more accounts than can be copied at once (the limit is 500). Nothing was created. Choose a built-in template and add the rest by hand.`);
    expect(await entitiesNamed(name)).toBe(0);
  });

  test('copy refused, one account cannot be placed (bad_number): the reason\'s text names the source row and the source entity, Not created  [red if: the text differs, or an entity is made]', async ({ page }) => {
    const name = `Broken ${tag()}`;
    const d = await openNew(page, name, 'Business');
    await choose(page, new RegExp(`^${TPL_NAMES.broken}`));
    await create(page);
    await expect(d).toContainText('Not created');
    await expect(d).toContainText(`1605 Accumulated depreciation couldn’t be copied: it differs from the template’s own account at that number, whether it is a contra account or not, so the number can’t be reused. Nothing was created. Choose another template, or change that account in ${TPL_NAMES.broken} first.`);
    expect(await entitiesNamed(name)).toBe(0);
  });

  // Addendum 1 §3 reasons duplicate and bad_name; texts: design-system-spec.md § Chart templates @ 6bb8f313 (`other` is not reachable by a fixture).
  for (const [key, row, text] of [
    ['swapped', '5205 Co-trustee and special trustee fees', 'another account under the same parent already has that name. Nothing was created. Choose another template, or rename one of them in Tpl Swapped Trust first.'],
    ['hidden', `5205 Trustee${String.fromCodePoint(0x200e)}fees`, 'its name has a hidden character in it. Nothing was created. Choose another template, or rename that account in Tpl Hidden Trust first.'],
  ] as const) {
    test(`copy refused (${key === 'swapped' ? 'duplicate' : 'bad_name'}): the reason's text names the source row and entity, Not created  [red if: the text differs, or an entity is made]`, async ({ page }) => {
      const name = `Reason ${tag()}`;
      const d = await openNew(page, name, 'Trust');
      await choose(page, new RegExp(`^${TPL_NAMES[key]}`));
      await create(page);
      await expect(d).toContainText('Not created');
      await expect(d).toContainText(`${row} couldn’t be copied: ${text}`);
      expect(await entitiesNamed(name)).toBe(0);
    });
  }
});

test.describe('the chart: group names, Find and disclosures', () => {
  test.use(state('owner'));
  async function chart(page: Page, entity: string): Promise<void> {
    await page.goto(`${base}/general-ledger?entity=${entity}`);
    await page.waitForLoadState('networkidle');
  }

  test('Find "fee" on the Trust: the six matches, the status line, Expand all and Collapse all hidden while searching; "yacht" finds none  [red if: a status text differs, or the buttons stay]', async ({ page }) => {
    await chart(page, ids().source); // the Trust template's six "fee" names; its added rows hold none
    const find = page.getByRole('searchbox', { name: 'Find an account by name or number' }).or(page.getByPlaceholder('Find an account by name or number'));
    await expect(page.getByRole('button', { name: 'Expand all', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Collapse all', exact: true })).toBeVisible();
    await find.first().fill('fee');
    await expect(page.getByText('6 accounts match “fee”. The accounts they sit under are shown, dimmed.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand all', exact: true })).toHaveCount(0);
    // spec @ f0bd8d48: a word of the name starts with the text, so "boat" does not find Sailboat [red if: Find matches anywhere in the name]
    await find.first().fill('boat');
    await expect(page.getByText('No account matches “boat”. Clear the search to see every account, or add one.', { exact: true })).toBeVisible();
    // a word start inside the name is found: "committee" finds Investment committee stipend
    await find.first().fill('committee');
    await expect(page.getByText(/^No account matches/)).toHaveCount(0);
    await expect(page.getByText('1 account matches “committee”. The accounts it sits under are shown, dimmed.', { exact: true })).toBeVisible(); // spec @ 4fa905c4
    await expect(page.getByText('Investment committee stipend').first()).toBeVisible();
    await find.first().fill('yacht');
    await expect(page.getByText('No account matches “yacht”. Clear the search to see every account, or add one.', { exact: true })).toBeVisible();
  });

  test('disclosures: classes and groups open; an account with accounts under it closed with its count; Expand opens it  [red if: the start state or the count differs]', async ({ page }) => {
    await chart(page, ids().source);
    const toggle = page.getByRole('button', { name: 'Expand 5200 Fiduciary fees', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('row').filter({ has: toggle })).toContainText('3 accounts'); // 5205, 5210 and the added Investment committee stipend
    await expect(page.getByRole('button', { name: /^Collapse 5000 Expenses/ })).toHaveAttribute('aria-expanded', 'true'); // POLY-243: Expenses and its groups start open
    await expect(page.getByRole('button', { name: /^Collapse 5010 / })).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Collapse 5200 Fiduciary fees', exact: true })).toHaveAttribute('aria-expanded', 'true');
  });

  test('a Corporation\'s chart names its groups Operating expenses, Deductible contributions and Non-deductible expenses  [red if: the base names show]', async ({ page }) => {
    const name = `Groups ${tag()}`;
    await openNew(page, name, 'Business');
    await create(page);
    await expect(toast(page).filter({ hasText: `Created ${name}` })).toBeVisible();
    const id = (await superMust(`SELECT id FROM public.entity WHERE name = '${name}'`))[0]![0]!;
    await chart(page, id);
    for (const g of ['5010 Operating expenses', '6000 Deductible contributions', '7000 Non-deductible expenses']) await expect(page.getByText(g).first(), g).toBeVisible();
    await expect(page.getByText('Investment and income-producing expenses')).toHaveCount(0);
  });
});

test.describe('a viewer', () => {
  test.use(state('viewer'));
  test('Find and the disclosures work for a viewer (spec: every role)  [red if: a viewer gets no Find or no disclosures]', async ({ page }) => {
    await page.goto(`${base}/general-ledger?entity=${ids().source}`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: 'Expand all', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand 5200 Fiduciary fees', exact: true })).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('the grouped picker (ruling §5)', () => {
  test.use(state('owner'));
  for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) test(`POLY-235 at ${vp.width}: the account list says more follow with a shadow at its foot, then under its header once scrolled; "Not listed" is one closed line that opens and stays on screen  [red if: a list that scrolls shows no cue, the foot takes the list's room, or the opened foot runs off the screen]`, async ({ page }) => {
    await page.setViewportSize(vp);
    await page.goto(`${base}/transactions?entity=${ids().source}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    await page.getByRole('dialog').getByRole('combobox', { name: 'Account, line 1' }).click();
    const list = page.getByTestId('combo-list');
    const box = page.getByRole('tree', { name: 'Accounts' });
    // POLY-262: rows that cannot be chosen opened one at a time (a press anywhere on one opens it) until the list is longer than its room.
    const closed = box.locator('[role="treeitem"][aria-expanded="false"]:not([aria-selected])');
    while (!(await box.evaluate((u) => u.scrollHeight > u.clientHeight)) && (await closed.count()) > 0) await closed.first().click();
    expect(await box.evaluate((u) => u.scrollHeight > u.clientHeight), 'the open list scrolls').toBe(true);
    await expect(list).toHaveClass(/combo-list--more-below/);
    await expect(list).not.toHaveClass(/combo-list--more-above/);
    await box.evaluate((u) => u.scrollTo({ top: u.scrollHeight }));
    await expect(list).toHaveClass(/combo-list--more-above/);
    await expect(list).not.toHaveClass(/combo-list--more-below/);
    const why = page.getByTestId('picker-why');
    await expect(why.locator('summary')).toHaveText(/Why some accounts aren.t listed/);
    await expect(why.getByText(/Not listed: bank, brokerage and card accounts/)).toBeHidden();
    expect((await why.boundingBox())!.height, 'closed, the foot is one line').toBeLessThan(40);
    await why.locator('summary').click();
    await expect(why.getByText(/Not listed: bank, brokerage and card accounts/)).toBeVisible();
    // Opened, the list gives up the room: the whole foot stays on screen.
    await expect.poll(async () => { const b = (await why.boundingBox())!; return b.y >= 0 && b.y + b.height <= vp.height; }, { message: 'the opened foot is on screen' }).toBe(true);
  });
  test('New journal entry\'s account picker: search first; five top levels drawn alike; typing gives one flat list with paths by name; none: the drawn line  [red if: a caption or a number shows, or a path or text differs]', async ({ page }) => {
    await page.goto(`${base}/transactions?entity=${ids().source}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    await page.getByRole('dialog').getByRole('combobox', { name: 'Account, line 1' }).click();
    // POLY-262 (design.md, layout B): five top levels drawn alike and closed, Expenses one of them; no caption, no number
    const tops = page.getByRole('tree', { name: 'Accounts' }).locator('[role="treeitem"][aria-level="1"]');
    await expect(tops).toHaveCount(5);
    await expect(tops.nth(4)).toHaveAttribute('aria-expanded', 'false');
    await expect(tops.nth(4).getByTestId('pk-name').first()).toHaveText('Expenses');
    await expect(page.getByTestId('combo-cap')).toHaveCount(0);
    // the path is the names above the match, from its group, by name only
    await page.keyboard.type('fiduc');
    const parent = page.getByRole('treeitem', { name: 'Fiduciary fees', exact: true });
    await expect(parent).toContainText('Investment expenses');
    await expect(parent).not.toContainText('5010');
    await expect(parent).not.toContainText('Expenses ›');
    await expect(parent).not.toContainText('› Fiduciary fees');
    await page.getByLabel('Search by name').fill('trustee fees');
    await expect(page.getByRole('treeitem', { name: 'Trustee fees', exact: true })).toContainText('Investment expenses › Fiduciary fees');
    await page.getByLabel('Search by name').fill('yacht');
    await expect(page.getByText('No account matches “yacht”.', { exact: true })).toBeVisible();
  });
});
