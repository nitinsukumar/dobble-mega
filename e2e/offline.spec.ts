import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test as base } from '@playwright/test';

// Stop a per-test loopback origin. WebKit's setOffline also blocks responses from service workers.
const test = base.extend<{ site: { origin: string; disconnect(): Promise<void> } }>({
  site: async ({}, use) => {
    const proxy = createServer((request, response) => {
      get({ hostname: '127.0.0.1', port: 8841, path: request.url }, (upstream) => {
        response.writeHead(upstream.statusCode!, upstream.headers);
        upstream.pipe(response);
      }).on('error', () => response.destroy());
    });
    await new Promise<void>((resolve, reject) => {
      proxy.once('error', reject);
      proxy.listen(0, '127.0.0.1', resolve);
    });
    const disconnect = () => new Promise<void>((resolve, reject) => {
      if (!proxy.listening) return resolve();
      proxy.close((error) => error ? reject(error) : resolve());
      proxy.closeAllConnections();
    });
    try {
      await use({ origin: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, disconnect });
    } finally {
      await disconnect();
    }
  },
});

test('Last Call opens and returns to the cached Game Hub offline', async ({ browser, site }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(site.origin);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await site.disconnect();
    await page.getByRole('link', { name: 'Last Call', exact: true }).click();
    await expect(page.getByRole('link', { name: /Play the Daily/ })).toBeVisible({ timeout: 4000 });
    await page.getByRole('link', { name: /^Easy/ }).click();
    await expect(page.getByRole('textbox', { name: 'Your word' })).toBeVisible();
    await page.reload();
    await page.getByRole('textbox', { name: 'Your word' }).fill('a');
    await expect(page.getByLabel('Seconds left')).toBeVisible();
    await page.getByRole('link', { name: 'Game Hub', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Games' }).getByRole('link')).toHaveCount(10);
  } finally {
    await context.close();
  }
});

test('a warmed Bellwether tower and the Game Hub still open offline', async ({ browser, site }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(site.origin);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.getByRole('link', { name: 'Bellwether', exact: true }).click();
    await expect(page.getByRole('slider')).toBeVisible();
    await site.disconnect();
    await page.reload();
    await expect(page.getByRole('slider')).toBeVisible();
    await page.getByRole('link', { name: 'Game Hub', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Games' }).getByRole('link')).toHaveCount(10);
  } finally {
    await context.close();
  }
});
