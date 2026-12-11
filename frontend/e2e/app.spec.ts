/**
 * Real-browser end-to-end tests (mock API build):
 *   E2E-NAV-002  search -> route preview -> start -> arrived
 *   E2E-POS-001  QR sticker link moves the dot
 *   E2E-OFF-001  network lost during a route: route still shown + offline banner
 *   ACC-UI-001   axe: no serious or critical accessibility problems on the main screens
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function withConsent(page: Page, lang = 'en') {
  await page.addInitScript((l) => {
    localStorage.setItem('tg.settings', JSON.stringify({ consent: 'granted', stepFree: false, voice: false, haptics: true }));
    localStorage.setItem('tg.lang', l);
  }, lang);
}

async function axe(page: Page, name: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${name}: ${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
}

async function routeToD232(page: Page) {
  await page.goto('/?at=D-0-D032');
  await expect(page.getByText('Your position: floor G')).toBeVisible();
  await page.getByRole('searchbox').fill('D232');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Navigate to D232' }).click();
  await expect(page.getByText('Route preview')).toBeVisible();
}

test('E2E-NAV-002 search -> route -> start -> arrived', async ({ page }) => {
  await withConsent(page);
  await routeToD232(page);
  await expect(page.getByText(/floors G → 1 → 2/)).toBeVisible();
  await expect(page.locator('path.leaflet-interactive[stroke="#ef4444"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Start' }).click();
  const total = Number((await page.getByText(/Step 1 of \d+/).textContent())!.match(/of (\d+)/)![1]);
  for (let i = 1; i < total - 1; i++) {
    await expect(page.getByText(`Step ${i} of ${total}`)).toBeVisible();
    await page.getByRole('button', { name: 'Next step' }).click();
  }
  await page.getByRole('button', { name: 'Next step' }).click(); // last walking step -> arrived
  await expect(page.getByRole('heading', { name: 'You have arrived' })).toBeVisible();
});

test('E2E-POS-001 QR sticker link sets the position', async ({ page }) => {
  await withConsent(page);
  await page.goto('/?at=D-2-D232');
  await expect(page.getByText('Your position: floor 2')).toBeVisible();
  await expect(page).toHaveURL(/\/$/); // the ?at= parameter is removed again
});

test('E2E-OFF-001 offline during a route', async ({ page, context }) => {
  await withConsent(page);
  await routeToD232(page);
  await page.getByRole('button', { name: 'Start' }).click();
  await context.setOffline(true);
  await expect(page.getByText(/Offline – showing/).first()).toBeVisible();
  await expect(page.getByText(/Step 1 of/)).toBeVisible();
  await page.getByRole('button', { name: 'Next step' }).click();
  await expect(page.getByText(/Step 2 of/)).toBeVisible();
  await context.setOffline(false);
});

test('ACC-UI-001 axe on the main screens (EN and TR)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await axe(page, 'consent');
  await page.getByRole('button', { name: 'Allow position' }).click();
  await axe(page, 'home');
  await routeToD232(page);
  await axe(page, 'route preview');
  await page.getByRole('button', { name: 'Start' }).click();
  await axe(page, 'navigation');
  await page.goto('/settings');
  await axe(page, 'settings');
  await page.goto('/search?q=capin');
  await expect(page.getByText(/Çapın/).first()).toBeVisible();
  await axe(page, 'search');
  await page.goto('/map/D/2');
  await axe(page, 'map');
  await page.goto('/admin/login');
  await axe(page, 'admin login');
  await page.goto('/');
  await page.getByRole('button', { name: /Change language/ }).click();
  await axe(page, 'home TR');
});
