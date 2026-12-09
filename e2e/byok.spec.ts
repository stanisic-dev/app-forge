import { expect, test } from '@playwright/test';
import { appState, forbidNativeDialogs, waitForStatus } from './helpers.js';

const KEY = 'sk-ant-e2e-0123456789abcdef';
const APP =
  '<plan>\n1. Page\n</plan>\n<write path="index.html"><!doctype html><html><body><h1>Hello from the key</h1></body></html></write>\n<check/>\n<finish>A hello page.</finish>';

test.beforeEach(({ page }) => forbidNativeDialogs(page));

test('your key: stays in memory, goes only to the provider, drives a real run', async ({ page }) => {
  const seen: { host: string; key: string | null }[] = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.host !== 'localhost:4319') {
      seen.push({ host: url.host, key: route.request().headers()['x-api-key'] ?? null });
      if (url.host === 'api.anthropic.com') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({
            content: [{ type: 'text', text: APP }],
            usage: { input_tokens: 1200, output_tokens: 90 },
            stop_reason: 'end_turn',
            model: 'claude-test',
          }),
        });
      }
      return route.abort();
    }
    return route.continue();
  });
  await page.goto('./');
  await page.getByRole('tab', { name: 'Your key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Use your own key' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog.locator('#k-err')).toHaveText(/key and a model/);
  await dialog.locator('#k-key').fill(KEY);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog).toBeHidden();

  await page.locator('#prompt').fill('A hello page');
  await page.locator('#send').click();
  await waitForStatus(page, 'finished');
  await expect(page.frameLocator('#frame').locator('h1')).toHaveText('Hello from the key');
  await expect(page.locator('#cost')).not.toHaveText('$0.00');

  expect(seen).toEqual([{ host: 'api.anthropic.com', key: KEY }]);
  const stored = await page.evaluate(
    () =>
      JSON.stringify({ ...localStorage }) +
      JSON.stringify({ ...sessionStorage }) +
      document.documentElement.outerHTML,
  );
  expect(stored).not.toContain('0123456789abcdef');
  expect(JSON.stringify(await appState(page))).not.toContain('0123456789abcdef');

  await page.getByRole('button', { name: 'Forget key' }).click();
  await expect(page.getByRole('dialog', { name: 'Use your own key' })).toBeVisible();
});
