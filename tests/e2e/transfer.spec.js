import { test, expect } from '@playwright/test';
import fs from 'fs';

async function openPage(browser) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (err) => {
    console.log('[pageerror]', err.message);
  });
  return { context, page };
}

async function createRoomViaHome(page) {
  const roomPromise = page.waitForResponse(
    (res) => res.url().includes('/api/rooms/create') && res.request().method() === 'POST'
  );
  await page.goto('/app');
  const res = await roomPromise;
  const json = await res.json();
  expect(json.roomId).toBeTruthy();
  return json.roomId;
}

async function waitForConnected(page) {
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 20000 });
}

// Matches the label the app derives from the visitor's platform, so the suite
// passes on Windows, macOS and Linux CI runners alike.
async function deviceLabel(page) {
  return page.evaluate(() => {
    const raw = String(
      (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ''
    ).toLowerCase();
    if (raw.includes('win')) return 'Windows PC';
    if (raw.includes('mac')) return 'Mac';
    if (raw.includes('iphone')) return 'iPhone';
    if (raw.includes('ipad')) return 'iPad';
    if (raw.includes('android')) return 'Android phone';
    if (raw.includes('linux')) return 'Linux device';
    return 'Device';
  });
}

async function pairViaRoom(browser) {
  const owner = await openPage(browser);
  const guest = await openPage(browser);
  const roomId = await createRoomViaHome(owner.page);
  await guest.page.goto(`/receive/${roomId}`);
  await waitForConnected(owner.page);
  await waitForConnected(guest.page);
  const label = await deviceLabel(guest.page);

  await owner.page.getByRole('button', { name: 'Pair this device' }).click();
  await expect(owner.page.getByText(`Paired with ${label}`)).toBeVisible({ timeout: 10000 });
  await expect(guest.page.getByText(`Paired with ${label}`)).toBeVisible({ timeout: 10000 });
  await expect(owner.page.getByRole('heading', { name: 'My Devices' })).toBeVisible({ timeout: 10000 });
  return { owner, guest, label };
}

test('room flow: connect via QR link, verify code, send multiple files + text, pair', async ({ browser }) => {
  const owner = await openPage(browser);
  const guest = await openPage(browser);

  const roomId = await createRoomViaHome(owner.page);
  await expect(owner.page.getByText('Scan to connect')).toBeVisible();
  await expect(
    owner.page.getByText('Waiting for the other device…', { exact: true })
  ).toBeVisible();

  const downloads = [];
  guest.page.on('download', (download) => downloads.push(download));

  await guest.page.goto(`/receive/${roomId}`);
  await waitForConnected(owner.page);
  await waitForConnected(guest.page);

  // Verification code matches on both sides
  const codeLocator = (page) => page.locator('p.tracking-\\[0\\.25em\\]');
  await expect(codeLocator(owner.page)).toBeVisible({ timeout: 10000 });
  await expect(codeLocator(guest.page)).toBeVisible({ timeout: 10000 });
  const ownerCode = (await codeLocator(owner.page).textContent()).trim();
  const guestCode = (await codeLocator(guest.page).textContent()).trim();
  expect(ownerCode).toMatch(/^\d{6}$/);
  expect(ownerCode).toBe(guestCode);

  // Send two files, one large enough to cross multiple 64KB chunks
  const file1 = Buffer.from(`hello from playwright ${'x'.repeat(300)}\n`);
  const file2 = Buffer.alloc(150000, 7);
  await owner.page.locator('input[type=file]').first().setInputFiles([
    { name: 'hello.txt', mimeType: 'text/plain', buffer: file1 },
    { name: 'blob.bin', mimeType: 'application/octet-stream', buffer: file2 }
  ]);
  await owner.page.getByRole('button', { name: /Send 2 files/ }).click();

  await expect(guest.page.getByRole('link', { name: /Save again/ }).first()).toBeVisible({ timeout: 20000 });
  await expect(guest.page.getByText('hello.txt').first()).toBeVisible({ timeout: 20000 });
  await expect(guest.page.getByText('blob.bin').first()).toBeVisible({ timeout: 20000 });
  await expect(owner.page.getByText('Sent', { exact: true })).toBeVisible({ timeout: 20000 });

  // Auto-download fired with correct bytes
  await expect.poll(() => downloads.length, { timeout: 15000 }).toBeGreaterThanOrEqual(2);
  const lengths = [];
  const names = [];
  for (const download of downloads) {
    const filePath = await download.path();
    lengths.push(fs.statSync(filePath).size);
    names.push(download.suggestedFilename());
  }
  expect(names).toEqual(expect.arrayContaining(['hello.txt', 'blob.bin']));
  expect(lengths).toEqual(expect.arrayContaining([file1.length, file2.length]));

  // Text over the channel
  const text = 'https://example.com/shared-link?token=abc';
  await owner.page.locator('#text-message').fill(text);
  await owner.page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(guest.page.getByText(text)).toBeVisible({ timeout: 10000 });

  // Reverse direction: guest sends a small file back to the owner
  await guest.page.locator('input[type=file]').first().setInputFiles([
    { name: 'reply.txt', mimeType: 'text/plain', buffer: Buffer.from('reply from guest') }
  ]);
  await guest.page.getByRole('button', { name: /Send 1 file/ }).click();
  await expect(owner.page.getByText('reply.txt').first()).toBeVisible({ timeout: 15000 });

  // Pair the devices
  const label = await deviceLabel(guest.page);
  await owner.page.getByRole('button', { name: 'Pair this device' }).click();
  await expect(owner.page.getByText(`Paired with ${label}`)).toBeVisible({ timeout: 10000 });
  await expect(guest.page.getByText(`Paired with ${label}`)).toBeVisible({ timeout: 10000 });
  await expect(owner.page.getByRole('heading', { name: 'My Devices' })).toBeVisible({ timeout: 10000 });

  // History local to the owner
  await expect(owner.page.getByText(/Recent transfers/)).toBeVisible({ timeout: 10000 });

  await owner.context.close();
  await guest.context.close();
});

test('paired devices: online presence and one-tap transfer without a QR scan', async ({ browser }) => {
  const { owner, guest, label } = await pairViaRoom(browser);

  // Both land on Home; presence should show the paired device online
  await owner.page.goto('/app');
  await guest.page.goto('/app');
  await expect(owner.page.getByText('Scan to connect')).toBeVisible();
  await expect(guest.page.getByText('Scan to connect')).toBeVisible();
  await expect(owner.page.getByText(/Online · tap to send/)).toBeVisible({ timeout: 15000 });

  // One-tap connect from owner
  await owner.page.getByRole('button', { name: new RegExp(label) }).first().click();
  await expect(owner.page.getByText('Paired device · one-tap transfer')).toBeVisible();
  await waitForConnected(owner.page);
  // Guest auto-accepts and enters the pair session
  await expect(guest.page.getByText('Paired device · one-tap transfer')).toBeVisible({ timeout: 15000 });
  await waitForConnected(guest.page);

  const downloads = [];
  guest.page.on('download', (download) => downloads.push(download));

  await owner.page.locator('input[type=file]').first().setInputFiles([
    { name: 'paired.txt', mimeType: 'text/plain', buffer: Buffer.from('one tap transfer') }
  ]);
  await owner.page.getByRole('button', { name: /Send 1 file/ }).click();
  await expect(guest.page.getByText('paired.txt').first()).toBeVisible({ timeout: 15000 });
  await expect.poll(() => downloads.length, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  const downloaded = await downloads[0].path();
  expect(fs.readFileSync(downloaded, 'utf8')).toBe('one tap transfer');

  await owner.context.close();
  await guest.context.close();
});

test('text QR route decodes locally from the URL fragment', async ({ browser }) => {
  const { encodeTextFragment } = await import('../../client/src/lib/crypto.js');
  const { context, page } = await openPage(browser);
  const text = 'https://example.com/?q=বাংলা-text';
  await page.goto(`/#t=${encodeTextFragment(text)}`);
  await expect(page.getByText('Scanned from QR')).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();
  await context.close();
});

test('PWA service worker handles the share target and Home picks up shared files', async ({ browser }) => {
  const { context, page } = await openPage(browser);
  await page.goto('/app');
  await expect(page.getByText('Scan to connect')).toBeVisible({ timeout: 15000 });

  const swReady = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(() => resolve(null), 8000))
    ]);
    return !!reg;
  });
  expect(swReady).toBe(true);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });

  const stored = await page.evaluate(async () => {
    const form = new FormData();
    form.append(
      'files',
      new File(['shared via share sheet'], 'shared-note.txt', { type: 'text/plain' })
    );
    form.append('text', 'hello shared text');
    const response = await fetch('/share-target', { method: 'POST', body: form });
    const entries = await new Promise((resolve, reject) => {
      const open = indexedDB.open('qrshare-inbox', 1);
      open.onsuccess = () => {
        const db = open.result;
        const req = db.transaction('inbox', 'readonly').objectStore('inbox').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      };
      open.onerror = () => reject(open.error);
    });
    return {
      responseOk: response.ok,
      entries: entries.map((e) => ({
        files: (e.files || []).map((f) => ({ name: f.name, size: f.size })),
        text: e.text
      }))
    };
  });
  expect(stored.responseOk).toBe(true);
  expect(stored.entries).toHaveLength(1);
  expect(stored.entries[0].files).toEqual([{ name: 'shared-note.txt', size: 22 }]);
  expect(stored.entries[0].text).toContain('hello shared text');

  // Opening the share redirect page loads the file into the picker and clears the inbox
  await page.goto('/app?share=inbox');
  await expect(page.getByText('shared-note.txt')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#text-message')).toHaveValue('hello shared text');
  const remaining = await page.evaluate(async () => {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('qrshare-inbox', 1);
      open.onsuccess = () => {
        const db = open.result;
        const req = db.transaction('inbox', 'readonly').objectStore('inbox').count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      };
      open.onerror = () => reject(open.error);
    });
  });
  expect(remaining).toBe(0);
  await context.close();
});

test('landing page renders, animates steps and its CTA enters the app', async ({ browser }) => {
  const { context, page } = await openPage(browser);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Send it across');
  await expect(
    page.getByRole('heading', { name: /Three steps between two devices/ })
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: /A private pipe/ })).toBeVisible();

  // Interactive how-it-works tabs switch the visual panel
  await expect(page.getByText('Camera feed — any device')).toBeVisible();
  await page.getByRole('tab', { name: /Send anything/ }).click();
  await expect(page.getByText('Outgoing batch — preview')).toBeVisible();
  await page.getByRole('tab', { name: /Verify & go/ }).click();
  await expect(page.getByText('Handshake complete')).toBeVisible();

  await page.getByText('Can I scan QR codes with my PC?').click();
  await expect(page.getByText(/Use your webcam/)).toBeVisible();

  await page.getByRole('button', { name: /Start a transfer/ }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText('Scan to connect')).toBeVisible({ timeout: 15000 });
  await context.close();
});

test('QR scanner decodes uploaded QR images (no camera needed)', async ({ browser }) => {
  const QRCode = (await import('qrcode')).default;
  const { encodeTextFragment } = await import('../../client/src/lib/crypto.js');
  const { context, page } = await openPage(browser);
  await page.goto('/app');
  await expect(page.getByText('Scan to connect')).toBeVisible({ timeout: 15000 });

  const base = new URL(page.url()).origin;
  const text = 'scanned from an image — https://example.com/x';
  const dataUrl = await QRCode.toDataURL(`${base}/#t=${encodeTextFragment(text)}`, {
    width: 420,
    margin: 2
  });
  const buffer = Buffer.from(dataUrl.split(',')[1], 'base64');

  await page.getByRole('button', { name: /Scan a QR code/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Scan QR code' });
  await expect(dialog).toBeVisible();
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer });

  await expect(page.getByRole('dialog', { name: 'Scanned content' })).toBeVisible({
    timeout: 10000
  });
  await expect(page.getByText(text)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  // Scanning a receive link navigates to the join page
  const roomId = await page.evaluate(async () => {
    const res = await fetch('/api/rooms/create', { method: 'POST' });
    const data = await res.json();
    return data.roomId;
  });
  const qr2 = await QRCode.toDataURL(`${base}/receive/${roomId}`, { width: 420, margin: 2 });
  const buffer2 = Buffer.from(qr2.split(',')[1], 'base64');
  await page.getByRole('button', { name: /Scan a QR code/ }).click();
  const dialog2 = page.getByRole('dialog', { name: 'Scan QR code' });
  await dialog2
    .locator('input[type=file]')
    .setInputFiles({ name: 'qr2.png', mimeType: 'image/png', buffer: buffer2 });
  await page.waitForURL(new RegExp(`/receive/${roomId}$`), { timeout: 10000 });
  await context.close();
});
