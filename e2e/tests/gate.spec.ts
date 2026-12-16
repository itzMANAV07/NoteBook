import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const ARTIFACT_DIR =
  'C:/Users/Manav/.gemini/antigravity/brain/93c8e1ea-1c06-4c76-96fa-11a427729318';

async function assertWcagClean(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

function relativeLuminance(rgbString: string): number {
  const match = /\d+/g;
  const parts = rgbString.match(match);
  if (parts === null || parts.length < 3) {
    throw new Error(`Unexpected RGB color string: ${rgbString}`);
  }
  const channels = [Number(parts[0]), Number(parts[1]), Number(parts[2])].map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrastRatio(fgRgb: string, bgRgb: string): number {
  const l1 = relativeLuminance(fgRgb);
  const l2 = relativeLuminance(bgRgb);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

test.describe('Section 15 Disguise Gate (Playwright, G2 Security, G3 Accessibility)', () => {
  test('renders fake 404 on fresh / and /xyz with zero pad requests, then unlocks and handles GATE_MODE=off', async ({
    browser,
    page,
  }) => {
    // 1. Fresh context on / shows the 404 disguise first (with gate on).
    const rootContext = await browser.newContext();
    try {
      const rootPage = await rootContext.newPage();
      const rootPadRequests: string[] = [];
      rootPage.on('request', (req) => {
        if (req.url().includes('/api/pads') || req.url().includes('/api/subpages')) {
          rootPadRequests.push(req.url());
        }
      });
      const rootRes = await rootPage.goto('/');
      expect(rootRes?.status()).toBe(200);
      await expect(rootPage).toHaveTitle('404 Not Found');
      await expect(rootPage.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
      await expect(rootPage.getByText('This page could not be found.')).toBeVisible();
      expect(rootPadRequests).toEqual([]);
    } finally {
      await rootContext.close();
    }

    // 2. When GATE_MODE=off, / renders the unlocked NoteBook landing cleanly.
    const offContext = await browser.newContext();
    try {
      await offContext.route('**/api/config', async (route) => {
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
      const offPage = await offContext.newPage();
      await offPage.goto('/');
      await expect(offPage).toHaveTitle('NoteBook');
      await expect(offPage.getByRole('heading', { name: /notebook/i })).toBeVisible();
    } finally {
      await offContext.close();
    }

    const padRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/pads') || req.url().includes('/api/subpages')) {
        padRequests.push(req.url());
      }
    });

    // Fresh deep link /xyz must return 200 with 404 disguise and make ZERO pad requests.
    const docRes = await page.goto('/xyz');
    expect(docRes?.status()).toBe(200);
    expect(docRes?.headers()['x-robots-tag']).toContain('noindex');
    expect(docRes?.headers()['x-robots-tag']).toContain('nofollow');
    expect(docRes?.headers()['cache-control']).toContain('no-cache');
    expect(docRes?.headers()['content-security-policy']).toContain("default-src 'self'");
    expect(docRes?.headers()['content-security-policy']).not.toContain('unsafe-inline');

    await expect(page).toHaveTitle('404 Not Found');
    await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
    await expect(page.getByText('This page could not be found.')).toBeVisible();
    await expect(page.getByLabel(/pad editor/i)).toHaveCount(0);
    expect(padRequests).toEqual([]);

    // Keyboard Tab reaches `continue`; Enter opens auto-focused Pad code entry.
    await page.keyboard.press('Tab');
    const continueButton = page.getByRole('button', { name: 'continue' });
    await expect(continueButton).toBeFocused();
    await page.keyboard.press('Enter');

    const input = page.getByLabel('Pad code');
    await expect(input).toBeFocused();

    // Esc returns back to 404 view.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();

    // Re-open entry; empty submit does nothing.
    await page.getByRole('button', { name: 'continue' }).click();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Pad code')).toBeFocused();
    await expect(page.getByRole('status')).toHaveText('');

    // Typed invalid / reserved codes show "Invalid code" and never touch the network.
    const typedSecretTracker: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('top-secret-invalid!') || req.url().includes('/api/gate')) {
        typedSecretTracker.push(req.url());
      }
    });
    await page.getByLabel('Pad code').fill('top-secret-invalid!');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText('Invalid code');
    expect(typedSecretTracker).toEqual([]);

    for (const reserved of ['api', 'ws', 'raw', 'export', 'assets']) {
      await page.getByLabel('Pad code').fill(reserved);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status')).toHaveText('Invalid code');
    }

    // Valid code navigates to /{normalized} and sessionStorage stores ONLY passed=1.
    await page.getByLabel('Pad code').fill('my-pad');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/\/my-pad$/);
    await expect(page).toHaveTitle('NoteBook');
    const editor = page.getByLabel('Pad editor for my-pad');
    await expect(editor).toBeVisible();

    const storageKeys = await page.evaluate(() => Object.keys(window.sessionStorage));
    const passedFlag = await page.evaluate(() => window.sessionStorage.getItem('passed'));
    expect(storageKeys).toEqual(['passed']);
    expect(passedFlag).toBe('1');

    // Save real content via live backend, reload in same tab -> stays unlocked (first-visit).
    await editor.fill('Unlocked pad note');
    await expect(page.getByRole('status')).toHaveText(/saved/i, { timeout: 5_000 });
    await page.reload();
    await expect(page.getByLabel('Pad editor for my-pad')).toHaveValue('Unlocked pad note');

    // Clicking root breadcrumb works once unlocked in the same tab.
    await page.getByRole('link', { name: 'NoteBook' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /notebook/i })).toBeVisible();

    // Opening a brand-new closed/reopened browser context shows the fake 404 gate again.
    const freshContext = await browser.newContext();
    try {
      const freshPage = await freshContext.newPage();
      await freshPage.goto('/my-pad');
      await expect(freshPage).toHaveTitle('404 Not Found');
      await expect(freshPage.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
      await expect(freshPage.getByLabel(/pad editor/i)).toHaveCount(0);
    } finally {
      await freshContext.close();
    }
  });

  test('does not return to 404 via Back button after unlocking a pad', async ({ browser }) => {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto('about:blank');
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();

      await page.getByRole('button', { name: 'continue' }).click();
      await page.getByLabel('Pad code').fill('back-nav-pad');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/back-nav-pad$/);
      await expect(page.getByLabel('Pad editor for back-nav-pad')).toBeVisible();

      await page.goBack();
      await expect(page).not.toHaveTitle('404 Not Found');
      expect(page.url()).toBe('about:blank');
    } finally {
      await context.close();
    }
  });

  test('re-locks on reload in strict mode and bypasses entry in GATE_DEEPLINK=pass mode', async ({
    browser,
  }) => {
    // 1. Strict mode stores nothing and re-locks on reload.
    const strictContext = await browser.newContext();
    try {
      await strictContext.route('**/api/config', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: { 'Cache-Control': 'no-store' },
          body: JSON.stringify({
            gateMode: 'strict',
            gateDeeplink: 'ask',
            gateRelockMinutes: 0,
          }),
        });
      });

      const page = await strictContext.newPage();
      await page.goto('/');
      await page.getByRole('button', { name: 'continue' }).click();
      await page.getByLabel('Pad code').fill('strict-pad');
      await page.keyboard.press('Enter');

      await expect(page).toHaveURL(/\/strict-pad$/);
      await expect(page.getByLabel('Pad editor for strict-pad')).toBeVisible();

      const storageKeys = await page.evaluate(() => Object.keys(window.sessionStorage));
      expect(storageKeys).toEqual([]);

      await page.reload();
      await expect(page).toHaveTitle('404 Not Found');
      await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
    } finally {
      await strictContext.close();
    }

    // 2. GATE_DEEPLINK=pass unlocks a direct link straight away after continue.
    const passContext = await browser.newContext();
    try {
      await passContext.route('**/api/config', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: { 'Cache-Control': 'no-store' },
          body: JSON.stringify({
            gateMode: 'first-visit',
            gateDeeplink: 'pass',
            gateRelockMinutes: 0,
          }),
        });
      });

      const page = await passContext.newPage();
      await page.goto('/direct-pass-pad');
      await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
      await page.getByRole('button', { name: 'continue' }).click();

      await expect(page).toHaveURL(/\/direct-pass-pad$/);
      await expect(page.getByLabel('Pad editor for direct-pass-pad')).toBeVisible();
    } finally {
      await passContext.close();
    }
  });

  test('passes WCAG 2.2 AA in light and dark themes, >=4.5:1 contrast, 200% zoom, reduced motion, and captures visual screenshots', async ({
    browser,
  }) => {
    for (const scheme of ['dark', 'light'] as const) {
      const desktopContext = await browser.newContext({
        colorScheme: scheme,
        viewport: { width: 1440, height: 900 },
      });
      try {
        const page = await desktopContext.newPage();
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
        await assertWcagClean(page);

        const continueBtn = page.getByRole('button', { name: 'continue' });
        const box = await continueBtn.boundingBox();
        expect(box).not.toBeNull();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);

        const colors = await page.evaluate(() => {
          const screen = document.querySelector('.gate-screen');
          const btn = document.querySelector('.gate-continue');
          if (screen === null || btn === null) {
            throw new Error('Expected .gate-screen and .gate-continue elements');
          }
          return {
            bg: getComputedStyle(screen).backgroundColor,
            fg: getComputedStyle(btn).color,
          };
        });
        expect(contrastRatio(colors.fg, colors.bg)).toBeGreaterThanOrEqual(4.5);

        await page.screenshot({
          path: `${ARTIFACT_DIR}/gate-notfound-${scheme}-desktop.png`,
          fullPage: false,
        });

        await continueBtn.click();
        await expect(page.getByLabel('Pad code')).toBeFocused();
        await assertWcagClean(page);
        if (scheme === 'dark') {
          await page.screenshot({
            path: `${ARTIFACT_DIR}/gate-entry-dark-desktop.png`,
            fullPage: false,
          });
        }
      } finally {
        await desktopContext.close();
      }

      // Mobile + 200% effective zoom check (320px narrow width, zero horizontal overflow).
      const mobileContext = await browser.newContext({
        colorScheme: scheme,
        viewport: { width: 320, height: 640 },
        deviceScaleFactor: 2,
      });
      try {
        const page = await mobileContext.newPage();
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow).toBe(false);
        await assertWcagClean(page);

        await page.screenshot({
          path: `${ARTIFACT_DIR}/gate-notfound-${scheme}-mobile.png`,
          fullPage: false,
        });
      } finally {
        await mobileContext.close();
      }
    }

    // Reduced-motion media query check.
    const reducedContext = await browser.newContext({ reducedMotion: 'reduce' });
    try {
      const page = await reducedContext.newPage();
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
      const animations = await page.evaluate(() => {
        const code = document.querySelector('.gate-code');
        const fade = document.querySelector('.gate-fade');
        return {
          code: code === null ? '' : getComputedStyle(code).animationName,
          fade: fade === null ? '' : getComputedStyle(fade).animationName,
        };
      });
      expect(animations.code).toBe('none');
      expect(animations.fade).toBe('none');
    } finally {
      await reducedContext.close();
    }
  });
});
