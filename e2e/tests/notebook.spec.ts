import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function assertWcagClean(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

test.describe('NoteBook M3 Sync, Conflict, Offline & WCAG 2.2 AA', () => {
  test.beforeEach(async ({ context }) => {
    await context.route('**/api/config', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({
          gateMode: 'off',
          gateDeeplink: 'ask',
          gateRelockMinutes: 0,
        }),
      });
    });
  });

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
    await expect(page.getByText(/no subpages yet/i)).toBeVisible();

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
    const skipLink = page.getByRole('link', { name: /skip to pad editor/i });
    await expect(skipLink).toBeAttached();
    await page.keyboard.press('Tab');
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

  test('lists direct subpages from parent_path, isolates underscores, serves raw .txt, streams valid .zip, and passes WCAG 2.2 AA', async ({
    page,
    request,
  }) => {
    // Create subtree containing underscores plus decoy sibling path with 'x' in place of '_'
    await page.goto('/e2e_proj');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);
    await page.getByLabel('Pad editor for e2e_proj').fill('Parent root notes');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await page.goto('/e2e_proj/child_one');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);
    await page.getByLabel('Pad editor for e2e_proj/child_one').fill('Child one <raw> UTF-8');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await page.goto('/e2e_proj/child_one/grand_child');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);
    await page.getByLabel('Pad editor for e2e_proj/child_one/grand_child').fill('Deep grand child');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    await page.goto('/e2exproj/decoy');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);
    await page.getByLabel('Pad editor for e2exproj/decoy').fill('Decoy must stay excluded');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });

    // Return to parent pad: sidebar shows direct child only, not grandchild or decoy
    await page.goto('/e2e_proj');
    const sidebar = page.getByRole('complementary', { name: /subpages/i });
    const directNav = sidebar.getByRole('navigation', { name: /direct subpages/i });
    await expect(directNav.getByRole('link', { name: 'child_one' })).toBeVisible();
    await expect(directNav.getByRole('link', { name: 'grand_child' })).toHaveCount(0);
    await expect(directNav.getByRole('link', { name: 'decoy' })).toHaveCount(0);

    // WCAG 2.2 AA check with populated subpages and export controls in light & dark mode
    await assertWcagClean(page);
    await page.getByRole('button', { name: /theme/i }).click();
    await page.getByRole('button', { name: /theme/i }).click();
    await assertWcagClean(page);

    // Raw text export response headers and body
    const rawRes = await request.get('/raw/e2e_proj/child_one.txt');
    expect(rawRes.status()).toBe(200);
    expect(rawRes.headers()['content-type']).toBe('text/plain; charset=utf-8');
    expect(rawRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(await rawRes.text()).toBe('Child one <raw> UTF-8');

    // Download ZIP via sidebar button and unzip real stream
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      sidebar.getByRole('link', { name: /download zip/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('e2e_proj.zip');
    const stream = await download.createReadStream();
    const bytes = await new Promise<Uint8Array>((resolveBytes, rejectBytes) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      stream.on('end', () => {
        resolveBytes(new Uint8Array(Buffer.concat(chunks)));
      });
      stream.on('error', rejectBytes);
    });
    const extracted = unzipSync(bytes);
    expect(Object.keys(extracted).sort()).toEqual([
      'e2e_proj.txt',
      'e2e_proj/child_one.txt',
      'e2e_proj/child_one/grand_child.txt',
    ]);
    expect(strFromU8(extracted['e2e_proj.txt'] ?? new Uint8Array())).toBe('Parent root notes');
    expect(strFromU8(extracted['e2e_proj/child_one.txt'] ?? new Uint8Array())).toBe(
      'Child one <raw> UTF-8',
    );
    expect(strFromU8(extracted['e2e_proj/child_one/grand_child.txt'] ?? new Uint8Array())).toBe(
      'Deep grand child',
    );

    // Clicking subpage link navigates via SPA and deleting child removes it from parent sidebar
    await directNav.getByRole('link', { name: 'child_one' }).click();
    await expect(page).toHaveURL(/\/e2e_proj\/child_one$/);
    const childEditor = page.getByLabel('Pad editor for e2e_proj/child_one');
    await expect(childEditor).toHaveValue('Child one <raw> UTF-8');
    await childEditor.fill('');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i, { timeout: 5_000 });

    await page
      .getByRole('navigation', { name: /breadcrumb/i })
      .getByRole('link', { name: 'e2e_proj' })
      .click();
    await expect(page.getByText(/no subpages yet/i)).toBeVisible();
  });

  test('enforces /robots.txt, strict zero-inline CSP, and accessible abuse report workflow', async ({
    page,
    request,
  }) => {
    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    expect(robotsRes.headers()['content-type']).toBe('text/plain; charset=utf-8');
    expect(robotsRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
    expect(await robotsRes.text()).toContain('Disallow: /');

    const cspErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      cspErrors.push(err.message);
    });

    const docResponse = await page.goto('/e2e_abuse');
    expect(docResponse?.headers()['content-security-policy']).toContain("style-src 'self'");
    expect(docResponse?.headers()['content-security-policy']).not.toContain('unsafe-inline');
    await expect(page.getByRole('status')).toHaveText(/empty pad/i);

    const sidebar = page.getByRole('complementary', { name: /subpages/i });
    await sidebar.getByText('Report abuse').click();
    await assertWcagClean(page);

    await sidebar.getByLabel('Reason').selectOption('malware_phishing');
    await sidebar.getByLabel(/details/i).fill('Automated phishing test report');
    await sidebar.getByRole('button', { name: /submit report/i }).click();
    await expect(sidebar.getByText(/Abuse report received \(ref #/i)).toBeVisible();

    expect(cspErrors).toEqual([]);
  });
});
