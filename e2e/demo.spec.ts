import { expect, test } from '@playwright/test';
import { appState, forbidNativeDialogs, waitForStatus } from './helpers.js';

test.beforeEach(({ page }) => forbidNativeDialogs(page));

test('demo: Stop mid-edit keeps whole files, a new instruction resumes and finishes', async ({ page }) => {
  await page.goto('./?mode=demo');
  await expect(page.getByRole('tab', { name: 'Demo' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#prompt')).not.toHaveValue('');
  await page.locator('#send').click();
  await expect(page.locator('#tree button[data-path="index.html"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('#stop').click();
  await waitForStatus(page, 'stopped');
  const stopped = await appState(page);
  expect(stopped.files['app.js']).toBeUndefined();
  expect(stopped.files['index.html']?.content).toMatch(/<\/html>\s*$/i);
  await expect(page.locator('#status')).toContainText('Stopped');

  await page.locator('#prompt').fill('Continue, and add a weekly completion bar.');
  await page.locator('#send').click();
  await waitForStatus(page, 'finished', 45_000);
  const done = await appState(page);
  expect(Object.keys(done.files).sort()).toEqual(['app.js', 'index.html', 'style.css']);
  expect(done.log.map((l) => l.title)).toContain('Resumed with a new instruction');
});

test('demo: sending while running interrupts the current run', async ({ page }) => {
  await page.goto('./?mode=demo');
  await page.locator('#send').click();
  await expect(page.locator('#send-label')).toHaveText('Interrupt & send');
  await page.locator('#prompt').fill('Actually, make it purple.');
  await page.locator('#send').click();
  await expect
    .poll(async () => (await appState(page)).log.filter((l) => l.title === 'Stopped').length)
    .toBe(1);
  await waitForStatus(page, 'finished', 45_000);
});
