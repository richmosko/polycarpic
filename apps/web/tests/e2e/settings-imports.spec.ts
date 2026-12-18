// POLY-204: Settings › Imports (/settings/import?entity=), for Sched Co (connections-fixtures.ts), nobody else's entity. The owner sees the four choices in
// the drawn order with Every 6 hours selected, saves Daily, and a reload keeps it; the viewer sees the value as text and no select (D11).
// Test ids are frontend-204's (POLY-204 web seam). The owner's test changes the value, so the viewer's reads either and asserts only the shape.
// Titles end [red if: <mutation>].
import { expect } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const sched = () => seed<SeededConn>('connections.json').sync.sched;
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });
const CHOICES = ['Every 6 hours', 'Every 12 hours', 'Daily', 'Off'];

test.describe('Settings › Imports: the owner', () => {
  test.use(state('owner'));
  test('four choices in order, Every 6 hours by default; Daily saves and survives a reload  [red if: Every 2 hours is offered, the default is another, or the save is lost]', async ({ page }) => {
    await page.goto(`${base}/settings/import?entity=${sched()}`);
    const select = page.locator('#import-schedule');
    await expect(select).toBeVisible();
    await expect(select.locator('option')).toHaveText(CHOICES);
    await expect(select).toHaveValue('6h');
    await select.selectOption('daily');
    await expect(page.getByTestId('schedule-saved')).toBeVisible();
    await page.reload();
    await expect(page.locator('#import-schedule')).toHaveValue('daily');
  });
});

test.describe('Settings › Imports: the viewer', () => {
  test.use(state('viewer'));
  test('the value as text and no select  [red if: the viewer gets the control, or sees nothing]', async ({ page }) => {
    await page.goto(`${base}/settings/import?entity=${sched()}`);
    await expect(page.getByTestId('schedule-value')).toHaveText(/^(Every 6 hours|Daily)$/);
    await expect(page.locator('#import-schedule')).toHaveCount(0);
    await expect(page.getByRole('combobox')).toHaveCount(0);
  });
});
