import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { appState, forbidNativeDialogs, waitForStatus } from './helpers.js';

const recording = JSON.parse(readFileSync('apps/web/public/replays/habit-tracker.json', 'utf8')) as {
  events: { type: string; path?: string; content?: string | null }[];
};

// Final file contents according to the recording itself.
const expected: Record<string, string> = {};
for (const e of recording.events)
  if (e.type === 'file_diff' && e.path) {
    if (e.content === null) delete expected[e.path];
    else expected[e.path] = e.content as string;
  }

test.beforeEach(({ page }) => forbidNativeDialogs(page));

test('replays the recorded session to the same files, plan and preview', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('./');
  await expect(page.getByRole('tab', { name: 'Replay' })).toHaveAttribute('aria-selected', 'true');
  await page.locator('.speed button[data-speed="4"]').click();
  await waitForStatus(page, 'finished');

  const state = await appState(page);
  const files = Object.fromEntries(Object.entries(state.files).map(([p, f]) => [p, f.content]));
  expect(files).toEqual(expected);
  expect(state.plan.length).toBeGreaterThan(0);
  expect(state.plan.every((s) => s.status === 'done')).toBe(true);
  const titles = state.log.map((l) => l.title);
  expect(titles).toContain('Stopped');
  expect(titles).toContain('Resumed with a new instruction');
  await expect(page.locator('#pos')).toHaveText(`${recording.events.length}/${recording.events.length}`);

  // The generated app really works inside the sandboxed frame.
  const app = page.frameLocator('#frame');
  await expect(app.locator('h1')).toContainText(/habit/i);
  const input = app.locator('input[type="text"], input:not([type])').first();
  await input.fill('Read 20 pages');
  await input.press('Enter');
  await expect(app.getByText('Read 20 pages').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('pause, step and scrub backwards rebuild the same state', async ({ page }) => {
  await page.goto('./');
  await page.locator('#play').click(); // pause
  await page.locator('#scrub').fill('0');
  await expect(page.locator('#pos')).toHaveText(/^0\//);
  expect(Object.keys((await appState(page)).files)).toEqual([]);
  for (let i = 0; i < 8; i++) await page.locator('#step').click();
  await expect(page.locator('#pos')).toHaveText(/^8\//);
  expect(Object.keys((await appState(page)).files).sort()).toEqual(['index.html', 'style.css']);
  await expect(page.locator('#tree button')).toHaveCount(2);
});

test('shows diffs with line numbers and switches to code view', async ({ page }) => {
  await page.goto('./');
  await page.locator('.speed button[data-speed="4"]').click();
  await waitForStatus(page, 'finished');
  await page.locator('#tree button[data-path="index.html"]').click();
  await expect(page.locator('#path')).toHaveText('index.html');
  await expect(page.locator('#editor .cm-editor')).toBeVisible();
  await expect(page.locator('#editor .cm-changedLine').first()).toBeVisible();
  await page.locator('[data-view="code"]').click();
  await expect(page.locator('#editor .cm-changedLine')).toHaveCount(0);
  await expect(page.locator('#editor .cm-content')).toContainText('<!DOCTYPE html>', { ignoreCase: true });
});
