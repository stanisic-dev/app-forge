import { expect, test } from '@playwright/test';
import { forbidNativeDialogs } from './helpers.js';

test.beforeEach(({ page }) => forbidNativeDialogs(page));

test('no horizontal overflow; panes and theme toggle work', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.locator('#theme').click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(before);
  const tabs = page.locator('.pane-tabs');
  if (await tabs.isVisible()) {
    await tabs.getByRole('button', { name: 'Preview' }).click();
    await expect(page.locator('#frame')).toBeVisible();
    await tabs.getByRole('button', { name: 'Files' }).click();
    await expect(page.locator('#tree')).toBeVisible();
  } else {
    await expect(page.locator('#frame')).toBeVisible();
    await expect(page.locator('#tree')).toBeVisible();
  }
});
