import { test, expect } from '@playwright/test';

test('footer legal links resolve to full legal pages', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  await page.goto('/');
  const footer = page.locator('footer');
  await expect(footer.getByRole('link', { name: 'Terms' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Privacy' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Cookies' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Contact' })).toBeVisible();
  // Redundant final CTA was removed; FAQ now flows straight into the footer
  await expect(page.getByText('Ready when you are')).toHaveCount(0);

  await footer.getByRole('link', { name: 'Terms' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
  await expect(page.getByText(/Last updated ·/)).toBeVisible();

  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /Information we do not collect/ })
  ).toBeVisible();

  await page.goto('/cookies');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cookie & Storage Policy' })
  ).toBeVisible();

  await page.goto('/contact');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contact & support' })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /github.com\/iftakharH\/qrshare\/issues/ })
  ).toBeVisible();

  // App shell footer links to the legal pages too
  await page.goto('/app');
  await expect(page.getByText('Scan to connect')).toBeVisible({ timeout: 15000 });
  const appFooter = page.locator('footer');
  await expect(appFooter.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await appFooter.getByRole('link', { name: 'Cookies' }).click();
  await expect(page).toHaveURL(/\/cookies$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cookie & Storage Policy' })
  ).toBeVisible();

  await context.close();
});
