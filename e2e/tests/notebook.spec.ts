import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function assertWcagClean(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

test.describe('NoteBook M3 Sync, Conflict, Offline & WCAG 2.2 AA', () => {
  test('opens pad, autosaves, and persists content across reload', async ({ page }) => {
    await page.goto('/e2e-persist');
    const editor = page.getByLabel('Pad editor for e2e-persist');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);

    await editor.fill('Hello E2E persistence');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await page.reload();
    await expect(page.getByLabel('Pad editor for e2e-persist')).toHaveValue(
      'Hello E2E persistence',
    );
    await expect(page.getByRole('status')).toHaveText(/saved/i);
  });

  test('syncs edits between two open tabs within polling interval', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();

    await tabA.goto('/e2e-two-tabs');
    await tabB.goto('/e2e-two-tabs');

    await expect(tabA.getByRole('status')).toHaveText(/empty pad/i);
    await expect(tabB.getByRole('status')).toHaveText(/empty pad/i);

    await tabA.getByLabel('Pad editor for e2e-two-tabs').fill('Shared update from Tab A');
    await expect(tabA.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await expect(tabB.getByLabel('Pad editor for e2e-two-tabs')).toHaveValue(
      'Shared update from Tab A',
      { timeout: 6_000 },
    );
    await expect(tabB.getByRole('status')).toHaveText(/saved/i);
  });

  test('displays non-destructive 409 conflict notice and recovers via Keep mine', async ({
    context,
  }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();

    await tabA.goto('/e2e-conflict');
    await tabB.goto('/e2e-conflict');
    await expect(tabB.getByRole('status')).toHaveText(/empty pad/i);

    // Pause background polling on Tab B momentarily so Tab B retains stale baseVersion=0
    await tabB.route('**/api/pads/e2e-conflict?lastUpdate=*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ changed: false, version: 0, lastUpdate: 0 }),
      });
    });

    await tabA.getByLabel('Pad editor for e2e-conflict').fill('Server winner v1');
    await expect(tabA.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await tabB.unroute('**/api/pads/e2e-conflict?lastUpdate=*');
    const editorB = tabB.getByLabel('Pad editor for e2e-conflict');
    await editorB.fill('Local unsaved draft');

    const conflictRegion = tabB.getByRole('region', { name: /sync conflict/i });
    await expect(conflictRegion).toBeVisible({ timeout: 5_000 });
    await expect(tabB.getByRole('status')).toHaveText(/conflict/i);
    await expect(editorB).toHaveValue('Local unsaved draft');

    await assertWcagClean(tabB);

    await conflictRegion.getByText('View server text').click();
    await expect(conflictRegion).toContainText('Server winner v1');

    await tabB.getByRole('button', { name: /keep mine/i }).click();
    await expect(tabB.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });
    await expect(editorB).toHaveValue('Local unsaved draft');

    await expect(tabA.getByLabel('Pad editor for e2e-conflict')).toHaveValue(
      'Local unsaved draft',
      { timeout: 6_000 },
    );
  });

  test('deletes empty pad row when cleared and stays empty after reload', async ({ page }) => {
    await page.goto('/e2e-empty-clear');
    const editor = page.getByLabel('Pad editor for e2e-empty-clear');

    await editor.fill('Temporary content');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await editor.fill('');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i, { timeout: 5_000 });

    await page.reload();
    await expect(page.getByLabel('Pad editor for e2e-empty-clear')).toHaveValue('');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);
  });

  test('preserves edits offline and recovers automatically when back online', async ({
    context,
    page,
  }) => {
    await page.goto('/e2e-offline');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);

    await context.setOffline(true);
    const editor = page.getByLabel('Pad editor for e2e-offline');
    await editor.fill('Written while offline');

    await expect(page.getByRole('status')).toHaveText(/offline/i, { timeout: 5_000 });
    await expect(page.getByRole('alert')).toContainText(/offline/i);
    await expect(editor).toHaveValue('Written while offline');

    await context.setOffline(false);
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 10_000 });

    await page.reload();
    await expect(page.getByLabel('Pad editor for e2e-offline')).toHaveValue(
      'Written while offline',
    );
  });

  test('passes WCAG 2.2 AA axe checks, keyboard skip-link, dark mode, and 320px reflow', async ({
    page,
  }) => {
    await page.goto('/');
    await assertWcagClean(page);

    await page.goto('/bad!path');
    await expect(page.getByRole('heading', { name: /invalid pad path/i })).toBeVisible();
    await assertWcagClean(page);

    await page.goto('/e2e-a11y');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);
    await assertWcagClean(page);

    // Light -> Dark theme toggle check with axe
    await page.getByRole('button', { name: /theme/i }).click();
    await assertWcagClean(page);
    await page.getByRole('button', { name: /theme/i }).click();
    await assertWcagClean(page);

    // Keyboard-only skip link check
    await page.reload();
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: /skip to pad editor/i });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Pad editor for e2e-a11y')).toBeFocused();

    // Narrow 320px viewport reflow check (zero horizontal overflow)
    await page.setViewportSize({ width: 320, height: 640 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);
  });
});
