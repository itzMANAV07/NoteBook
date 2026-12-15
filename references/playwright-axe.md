Source URL(s): https://playwright.dev/docs/accessibility-testing , https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright
Retrieval date: 2026-12-15
Library / Spec version: Playwright + `@axe-core/playwright`
Verified: yes

# Playwright + Axe Accessibility Testing Recipe (Gate G3)

## 1. Automated Scan Pattern (`@axe-core/playwright`)

Target WCAG 2.2 AA cumulatively (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22a`, `wcag22aa`):

```ts
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('pad page passes WCAG 2.2 AA checks', async ({ page }) => {
  await page.goto('/test-pad');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();

  const seriousOrCritical = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(seriousOrCritical).toEqual([]);
  expect(results.violations).toEqual([]);
});
```

## 2. State-Based & Manual Keyboard Checks (Required Beyond Axe)

`axe-core` catches ~30–50% of WCAG issues. Gate G3 also requires Playwright coverage of:

- **Interactive states**: open/collapsed sidebar, dark and light theme modes (`prefers-color-scheme`), conflict banner visible, offline/error state.
- **Keyboard-only walkthrough**: Tab from skip link -> breadcrumbs -> sidebar toggle -> sidebar links -> editor (`aria-label` present) -> verify `:focus-visible` indicator and no obscured focus (WCAG 2.4.11).
- **Zoom / Reflow**: Viewport tested at `1280x800` (200% zoom equivalent / `640px` and `320px` mobile width) with zero clipped controls or horizontal scroll traps.
- **Reduced motion**: Emulate `page.emulateMedia({ reducedMotion: 'reduce' })` and verify no blocking transitions.
