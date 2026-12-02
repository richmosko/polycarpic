// POLY-181 criteria 2 and 3 (design: docs/DESIGN design-system-spec.md § The account popover): every enabled item of the account menu shows one
// highlight (--accent fill, --accent-foreground ink) on pointer hover and on arrow-key focus, never the text-select cursor; disabled items show
// not-allowed. Desktop popover (Ada, 1409px) and phone sheet (Mona, 390px), light and dark. Colours come from src/app.css through token(); no hex.
// Titles end [red if: <mutation>].
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { base } from './support.ts';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
export function token(mode: 'light' | 'dark', name: string): string {
  const sel = mode === 'dark' ? '\\.dark' : ':root';
  const block = [...css.matchAll(new RegExp(`(?:^|\\})\\s*${sel}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join('\n');
  const v = block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]?.trim();
  if (!v) throw new Error(`token ${name} missing in ${mode}`);
  const h = v.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!h) return v.replace(/\s+/g, ' ').replace(/,(\S)/g, ', $1');
  return `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`;
}

type Surface = 'popover' | 'sheet';
const surfaces: { name: Surface; user: string | null; viewport: { width: number; height: number }; account: string }[] = [
  { name: 'popover', user: null, viewport: { width: 1409, height: 840 }, account: 'Ada Lovelace' },
  { name: 'sheet', user: 'mona', viewport: { width: 390, height: 844 }, account: 'Mona Owner' },
];

async function openMenu(page: Page, s: (typeof surfaces)[number]): Promise<Locator> {
  await page.goto(`${base}/dashboard`);
  await page.waitForLoadState('networkidle');
  if (s.name === 'sheet') await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  const scope = s.name === 'sheet' ? page.getByRole('dialog', { name: 'Menu', exact: true }) : page.getByTestId('sidebar');
  await scope.getByRole('button', { name: s.account }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}
const css$ = (loc: Locator, prop: string) => loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
// What the browser makes of an expression, so a colour-mix in the design is compared as the browser resolves it.
const resolve = (page: Page, expr: string) => page.evaluate((x) => { const p = document.createElement('div'); p.style.backgroundColor = x; document.body.append(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; }, expr);

for (const s of surfaces) {
  for (const mode of ['light', 'dark'] as const) {
    test.describe(`account menu ${s.name}, ${mode}`, () => {
      test.use({ viewport: s.viewport, ...(s.user ? { storageState: `tests/e2e/.auth/ent-${s.user}.json` } : {}) });
      test.beforeEach(async ({ context }) => {
        if (mode === 'dark') await context.addCookies([{ name: 'poly-theme', value: 'dark', url: base }]);
      });

      test('no enabled item shows the text-select cursor (pointer, select-none); disabled items show not-allowed  [red if: an item keeps cursor auto, or a disabled item is not not-allowed]', async ({ page }) => {
        const menu = await openMenu(page, s);
        const items = menu.locator('[role="menuitem"], [role="menuitemradio"]');
        const n = await items.count();
        expect(n, 'the menu has items').toBeGreaterThanOrEqual(5);
        let enabled = 0, disabled = 0;
        for (let i = 0; i < n; i++) {
          const it = items.nth(i);
          const label = (await it.textContent())?.trim();
          if ((await it.getAttribute('aria-disabled')) === 'true') {
            disabled++;
            expect(await css$(it, 'cursor'), `disabled ${label}`).toBe('not-allowed');
          } else {
            enabled++;
            expect([label, await css$(it, 'cursor'), await css$(it, 'user-select')], `enabled ${label}`).toEqual([label, 'pointer', 'none']);
          }
        }
        expect(disabled, 'Profile and Preferences (and Keyboard shortcuts on the popover) are disabled').toBeGreaterThanOrEqual(2);
        expect(enabled, 'Settings, Notifications, Log out are enabled').toBeGreaterThanOrEqual(3);
      });

      test('pointer hover fills each enabled item with --accent and inks it --accent-foreground; Log out stays destructive; disabled items never fill  [red if: Settings or Log out has no highlight, or a disabled item highlights]', async ({ page }) => {
        const menu = await openMenu(page, s);
        const popoverFill = await css$(menu, 'background-color');
        const items = menu.locator('[role="menuitem"]');
        for (const label of ['Settings', 'Notifications', 'Log out']) {
          const it = menu.getByRole('menuitem', { name: label, exact: true });
          await it.hover();
          const fill = await css$(it, 'background-color');
          const want = label === 'Log out' && mode === 'dark' ? await resolve(page, `color-mix(in srgb, ${token(mode, '--destructive')} 15%, ${token(mode, '--popover')})`) : token(mode, '--accent');
          expect([label, fill], `${label} on hover`).toEqual([label, want]);
          expect(await css$(it, 'color'), `${label} ink`).toBe(label === 'Log out' ? token(mode, '--destructive') : token(mode, '--accent-foreground'));
        }
        for (const label of ['Profile', 'Preferences']) {
          const it = items.filter({ hasText: label }).first();
          await it.hover({ force: true });
          expect(await css$(it, 'background-color'), `${label} (disabled) does not fill`).toBe('rgba(0, 0, 0, 0)');
        }
        expect(popoverFill).toBe(token(mode, '--popover'));
      });

      test('arrow-key focus shows the same highlight on Settings, Notifications and Log out  [red if: keyboard focus has no fill on an item]', async ({ page }) => {
        const menu = await openMenu(page, s);
        const seen = new Map<string, string>();
        for (let i = 0; i < 12 && seen.size < 3; i++) {
          await page.keyboard.press('ArrowDown');
          const hi = menu.locator('[data-highlighted]').first();
          if (!(await hi.count())) continue;
          const label = ((await hi.textContent()) ?? '').trim();
          if (['Settings', 'Notifications', 'Log out'].includes(label)) seen.set(label, await css$(hi, 'background-color'));
        }
        expect([...seen.keys()].sort(), 'arrow keys reach all three').toEqual(['Log out', 'Notifications', 'Settings']);
        for (const [label, fill] of seen) {
          const want = label === 'Log out' && mode === 'dark' ? await resolve(page, `color-mix(in srgb, ${token(mode, '--destructive')} 15%, ${token(mode, '--popover')})`) : token(mode, '--accent');
          expect([label, fill]).toEqual([label, want]);
        }
      });
    });
  }
}
