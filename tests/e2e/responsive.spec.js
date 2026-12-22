import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { name: 'mobile-360', width: 360, height: 780 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'desktop-1280', width: 1280, height: 800 }
];

async function overflowReport(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const offenders = [];
    for (const el of document.querySelectorAll('body *')) {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' || style.visibility === 'hidden' || style.display === 'none') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      let parent = el.parentElement;
      let clipped = false;
      while (parent && parent !== document.documentElement) {
        const ps = getComputedStyle(parent);
        if (/(hidden|clip)/.test(ps.overflowX) || /(hidden|clip)/.test(ps.overflow)) {
          clipped = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (clipped) continue;
      if (rect.right > vw + 1 || rect.left < -1) {
        offenders.push({
          tag: el.tagName,
          cls: typeof el.className === 'string' ? el.className.slice(0, 90) : '',
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          text: (el.textContent || '').trim().slice(0, 40)
        });
      }
    }
    return { vw, scrollWidth: document.documentElement.scrollWidth, offenders: offenders.slice(0, 8) };
  });
}

for (const viewport of VIEWPORTS) {
  test(`no horizontal overflow at ${viewport.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const landing = await overflowReport(page);
    expect(landing.scrollWidth, `landing scrollWidth ${JSON.stringify(landing.offenders)}`).toBeLessThanOrEqual(landing.vw + 1);
    expect(landing.offenders, 'landing offenders').toEqual([]);

    await page.goto('/app');
    await expect(page.getByText('Scan to connect')).toBeVisible({ timeout: 15000 });
    const app = await overflowReport(page);
    expect(app.scrollWidth, `app scrollWidth ${JSON.stringify(app.offenders)}`).toBeLessThanOrEqual(app.vw + 1);
    expect(app.offenders, 'app offenders').toEqual([]);

    await page.goto('/#t=hello-world');
    await expect(page.getByText('Scanned from QR')).toBeVisible();
    const textPage = await overflowReport(page);
    expect(textPage.scrollWidth).toBeLessThanOrEqual(textPage.vw + 1);

    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
    const termsPage = await overflowReport(page);
    expect(termsPage.scrollWidth).toBeLessThanOrEqual(termsPage.vw + 1);

    await page.goto('/contact');
    await expect(page.getByRole('heading', { level: 1, name: 'Contact & support' })).toBeVisible();
    const contactPage = await overflowReport(page);
    expect(contactPage.scrollWidth).toBeLessThanOrEqual(contactPage.vw + 1);

    await context.close();
  });
}
