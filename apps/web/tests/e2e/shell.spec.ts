// POLY-128 criteria 2-4 (ruling R3, R4, R6, R8, R10): the shell, with no session, in light and dark.
// Contract with the builder (ids the spec reads): data-testid="sidebar" on the sidebar root, "top-row" on the single top row,
// "sidebar-toggle" on the brand-row collapse control; avatar trigger = button named "Account" inside the sidebar.
// Expected colours are parsed from src/app.css at test time (tokens.test.ts ties that file to DESIGN); no hex in here.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = `http://localhost:${process.env.E2E_PORT ?? 4173}`;
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function token(mode: 'light' | 'dark', name: string): string {
  const sel = mode === 'dark' ? '\\.dark' : ':root';
  const block = [...css.matchAll(new RegExp(`(?:^|\\})\\s*${sel}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join('\n');
  const v = block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]?.trim();
  if (!v) throw new Error(`token ${name} missing in ${mode}`);
  return toRgb(v);
}
// #rrggbb -> rgb(r, g, b); rgba(r, g, b, a) -> rgba(r, g, b, a) as Chromium prints it.
function toRgb(v: string): string {
  const h = v.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (h) return `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`;
  return v.replace(/\s+/g, ' ').replace(/,(\S)/g, ', $1');
}
const bg = (page: Page, id: string) => page.getByTestId(id).evaluate((e) => getComputedStyle(e).backgroundColor);
const fg = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);

for (const mode of ['light', 'dark'] as const) {
  test.describe(`shell, ${mode}`, () => {
    test.beforeEach(async ({ context, page }) => {
      if (mode === 'dark') await context.addCookies([{ name: 'poly-theme', value: 'dark', url: base }]);
      await page.goto(`${base}/dashboard`);
      await page.waitForLoadState('networkidle'); // handlers attach after hydration
    });

    test(`html class and token values on sidebar and top row  [red if: tokens unwired, wrong mode, or a raw colour used]`, async ({ page }) => {
      await expect(page.locator('html')).toHaveClass(mode === 'dark' ? /(^|\s)dark(\s|$)/ : /^(?!.*\bdark\b)/);
      expect(await bg(page, 'sidebar')).toBe(token(mode, '--sidebar'));
      // POLY-178 (was: the first link, which is the current Dashboard item): the current item has its own label colour now, so an item that is not current carries the plain one.
      expect(await fg(page, '[data-testid="sidebar"] a:not([aria-current])')).toBe(token(mode, '--sidebar-foreground'));
      expect(await bg(page, 'top-row')).toBe(token(mode, '--background'));
      expect(await fg(page, '[data-testid="top-row"] h1, [data-testid="top-row"] [data-testid="title"]')).toBe(token(mode, '--foreground'));
    });

    test(`eight nav items in order, current marked, popover at the foot, one top row, no other header  [red if: item missing/reordered, no aria-current, second <header>]`, async ({ page }) => {
      const links = page.getByTestId('sidebar').getByRole('link');
      const names = ['Dashboard', 'Transactions', 'General Ledger', 'Custodial Accounts', 'Allocation', 'Tax', 'Reports', 'Entities'];
      await expect(links).toHaveText(names);
      await expect(page.getByTestId('sidebar').locator('[aria-current="page"]')).toHaveText('Dashboard');
      await expect(page.getByTestId('top-row')).toHaveCount(1);
      expect(await page.locator('header').count()).toBeLessThanOrEqual(1);
      await expect(page.locator('main > :first-child')).toHaveAttribute('data-testid', 'top-row');
      const trigger = page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' });
      await trigger.click();
      await expect(page.getByRole('menuitem')).toHaveText(['Profile', 'Settings', 'Notifications', 'Preferences', 'Keyboard shortcuts', 'Log out']);
    });

    // POLY-178 (ruling R6; §5 rows 178-1, 178-2): the drawn colours, by computed value against the token, not by class name.
    test(`the current nav item's label is --sidebar-accent-foreground, not the inherited near-black  [red if: the current item sets no text colour]`, async ({ page }) => {
      const cur = page.getByTestId('sidebar').locator('[aria-current="page"]');
      const colour = await cur.evaluate((e) => getComputedStyle(e).color);
      expect(colour).toBe(token(mode, '--sidebar-accent-foreground')); // POLY-181: dark mode takes the light mode's dark sidebar, so the two ink tokens are one value there; the other-item check below still tells the current item's colour is drawn.
      const other = await page.getByTestId('sidebar').getByRole('link', { name: 'Tax', exact: true }).evaluate((e) => getComputedStyle(e).color);
      expect(other, 'the other items keep the plain label colour').toBe(token(mode, '--sidebar-foreground'));
    });

    test(`the avatar circle is filled --secondary with --secondary-foreground initials, not --sidebar-border  [red if: the circle keeps bg-sidebar-border]`, async ({ page }) => {
      const circle = page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' }).locator('span', { hasText: /^A$/ }).first();
      const [fill, ink] = await circle.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
      expect(fill).toBe(token(mode, '--secondary'));
      expect(fill).not.toBe(token(mode, '--sidebar-border'));
      expect(ink).toBe(token(mode, '--secondary-foreground'));
    });

    test(`axe: zero A/AA violations on sidebar and top row incl. contrast  [red if: a token pair fails 4.5:1/3:1 or a control lacks a name]`, async ({ page }) => {
      const r = await new AxeBuilder({ page })
        .include('[data-testid="sidebar"]')
        .include('[data-testid="top-row"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    });

    test(`Tab order: brand control, Search, eight items, avatar trigger, then top row; focus ring visible; Esc returns focus  [red if: order changes, outline none, focus lost on Esc]`, async ({ page }) => {
      const order: string[] = [];
      const seen = async () =>
        page.evaluate(() => {
          const e = document.activeElement as HTMLElement;
          return { id: e.getAttribute('data-testid') ?? e.textContent?.trim() ?? '', outline: getComputedStyle(e).outlineStyle, ow: getComputedStyle(e).outlineWidth, shadow: getComputedStyle(e).boxShadow };
        });
      for (let i = 0; i < 11; i++) {
        await page.keyboard.press('Tab');
        const s = await seen();
        order.push(s.id);
        expect(s.outline !== 'none' || s.shadow !== 'none', `focus ring on ${s.id}`).toBe(true);
      }
      // POLY-225: the sidebar's Search button is a Tab stop between the toggle and Dashboard
      expect(order.slice(0, 10)).toEqual(['sidebar-toggle', 'search-open', 'Dashboard', 'Transactions', 'General Ledger', 'Custodial Accounts', 'Allocation', 'Tax', 'Reports', 'Entities']);
      expect(order[10]).toMatch(/Ada Lovelace/);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toBeHidden();
      await expect(page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' })).toBeFocused();
    });
  });
}

test('CSP headers (C-07) and root redirect  [red if: script-src gains unsafe-inline, frame-ancestors/object-src missing, / not 307 -> /dashboard]', async ({ request }) => {
  const res = await request.get(`${base}/dashboard`);
  const csp = res.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  const script = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src')) ?? '';
  expect(script).not.toContain("'unsafe-inline'");
  const root = await request.get(`${base}/`, { maxRedirects: 0 });
  expect(root.status()).toBe(307);
  expect(root.headers()['location']).toMatch(/\/dashboard\?entity=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/); // POLY-87 R3: the landing entity
});

test('Theme is a Light/Dark/Auto radio group that writes the cookie and class  [red if: a choice missing, cookie not written, class not set]', async ({ page, context }) => {
  await page.goto(`${base}/dashboard`);
  await page.waitForLoadState('networkidle'); // handlers attach after hydration
  for (const [choice, cls] of [['Dark', /(^|\s)dark(\s|$)/], ['Light', /^(?!.*\bdark\b)/], ['Auto', /(^|\s)(auto|dark)(\s|$)/]] as const) {
    await page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' }).click();
    await expect(page.getByRole('menuitemradio')).toHaveText(['Light', 'Dark', 'Auto']);
    await page.getByRole('menuitemradio', { name: choice }).click();
    await expect(page.locator('html')).toHaveClass(cls);
    expect((await context.cookies(base)).find((c) => c.name === 'poly-theme')?.value).toBe(choice.toLowerCase());
    await page.keyboard.press('Escape');
  }
});

test.describe('auto follows the OS scheme without inline script', () => {
  for (const scheme of ['dark', 'light'] as const) {
    test(`cookie auto + colorScheme ${scheme}  [red if: theme.js missing or not loaded before paint]`, async ({ browser }) => {
      const ctx = await browser.newContext({ colorScheme: scheme });
      await ctx.addCookies([{ name: 'poly-theme', value: 'auto', url: base }]);
      const page = await ctx.newPage();
      await page.goto(`${base}/dashboard`);
      await page.waitForLoadState('networkidle'); // handlers attach after hydration
      const dark = scheme === 'dark';
      await expect(page.locator('html')).toHaveClass(dark ? /(^|\s)dark(\s|$)/ : /^(?!.*\bdark\b)/);
      expect(await bg(page, 'sidebar')).toBe(token(dark ? 'dark' : 'light', '--sidebar'));
      await page.emulateMedia({ colorScheme: dark ? 'light' : 'dark' });
      await expect(page.locator('html')).toHaveClass(dark ? /^(?!.*\bdark\b)/ : /(^|\s)dark(\s|$)/);
      await ctx.close();
    });
  }
});

// POLY-178 (ruling R6; §5 row 178-3): the desktop account menu as drawn. Keyboard shortcuts with its icon; Theme one row, three choices
// in one segmented control that stay menuitemradio, reachable by the arrow keys.
// POLY-178 (ruling R5, Addenda 1 and 2; §5 row 178-5): a signed-in 404 renders inside the shell, says nothing of the address, and is never stored.
test.describe('a signed-in 404', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('status 404 and no-store; DESIGN\u2019s heading in the shell with the sidebar, no current item, and the top bar titled "Page not found"  [red if: Kit\u2019s bare "404 Not Found", a current nav item, or the fallback title "Polycarpic"]', async ({ page }) => {
    const res = await page.goto(`${base}/no-such-page?q=QMARK-9f3#FMARK-9f3`);
    await page.waitForLoadState('networkidle');
    expect(res!.status()).toBe(404);
    expect(res!.headers()['cache-control']).toBe('no-store');
    expect((await res!.headersArray()).filter((h) => h.name.toLowerCase() === 'set-cookie'), 'a signed-in 404 sets no cookie').toEqual([]); // seceng S2.3: web never refreshes the session cookie (headers() omits set-cookie, so the array form)
    await expect(page.getByTestId('sidebar')).toBeVisible();
    await expect(page.getByTestId('sidebar').locator('[aria-current="page"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'There\u2019s nothing at this address' })).toBeVisible();
    await expect(page.getByTestId('page-status')).toContainText('The link may be mistyped or out of date, or the page has moved. Nothing in your books has changed.');
    await expect(page.getByTestId('page-status').getByRole('link', { name: 'Go to Dashboard', exact: true })).toHaveAttribute('href', '/dashboard');
    await expect(page.getByTestId('top-row').locator('#page-title')).toHaveText('Page not found');
    await expect(page.getByText('404 Not Found', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('page-status').getByRole('heading', { level: 1 })).toBeFocused();
    const html = await page.content();
    for (const marker of ['no-such-page', 'QMARK-9f3', 'FMARK-9f3']) expect(html, marker).not.toContain(marker);
  });
  test('a marker in the path, in the query and in the fragment is absent from the HTML of the response, one request each; a percent-encoded tag and U+202E are not echoed  [red if: the page echoes any part of the address]', async ({ request }) => {
    const bidi = encodeURIComponent(String.fromCodePoint(0x202e));
    for (const [what, path, marker] of [
      ['path', '/PATHMARK-4c1/x', 'PATHMARK-4c1'],
      ['query', '/no-such-page?q=QUERYMARK-4c1', 'QUERYMARK-4c1'],
      ['encoded tag', '/%3Cb%3EBOLDMARK-4c1%3C/b%3E', 'BOLDMARK-4c1'],
      ['encoded bidi', `/before${bidi}after`, 'before'],
    ] as const) {
      const r = await request.get(`${base}${path}`);
      expect(r.status(), what).toBe(404);
      const body = await r.text();
      expect(body, what).not.toContain(marker);
      expect(body, what).not.toContain(bidi);
      expect(body, what).not.toContain(String.fromCodePoint(0x202e));
      expect(body, what).toContain('There\u2019s nothing at this address');
    }
  });
});

test.describe('the desktop account menu, as drawn', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('Keyboard shortcuts has an icon and is disabled; Theme is one row; the three choices share one top  [red if: the label stays "Shortcuts", no svg, or Theme is a heading over stacked rows]', async ({ page }) => {
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' }).click();
    const shortcuts = page.getByRole('menuitem', { name: 'Keyboard shortcuts', exact: true });
    await expect(shortcuts).toBeVisible();
    await expect(shortcuts).toHaveAttribute('aria-disabled', 'true');
    expect(await shortcuts.locator('svg').count(), 'an icon in the item').toBe(1);
    const radios = page.getByRole('menuitemradio');
    await expect(radios).toHaveText(['Light', 'Dark', 'Auto']);
    const boxes = await radios.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(new Set(boxes.map(Math.round)).size, `one top for the three choices: ${boxes}`).toBe(1);
    const theme = page.getByText('Theme', { exact: true });
    const t = (await theme.boundingBox())!;
    const first = (await radios.first().boundingBox())!;
    expect(Math.abs(t.y + t.height / 2 - (first.y + first.height / 2)), 'the word Theme sits on the choices\' row').toBeLessThan(first.height);
  });
  test('keyboard: open the menu, arrow to Dark, Enter sets the cookie and the class  [red if: the choices are not menu items, or the arrow keys skip them]', async ({ page, context }) => {
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    for (let i = 0; i < 12; i++) {
      if ((await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).evaluate((e) => e === document.activeElement || e.hasAttribute('data-highlighted')))) break;
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/);
    expect((await context.cookies(base)).find((c) => c.name === 'poly-theme')?.value).toBe('dark');
  });
  // /reports passes no actions; /dashboard passes Refresh since POLY-63 (DESIGN §5.2 #book-more-open)
  test('1280: no "More actions" control on a page that passes no actions (178-4, R4)  [red if: the control renders empty]', async ({ page }) => {
    await page.goto(`${base}/reports`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0);
  });
});
