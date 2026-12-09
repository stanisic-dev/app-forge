#!/usr/bin/env node
// Captures the README media from the real UI: screenshots and the hero clip.
//   npm run build && npx vite preview apps/web --port 4319 &
//   node tools/capture-media.mjs http://localhost:4319/ docs/media
import { chromium } from '@playwright/test';
import { mkdir, rename, readdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'http://localhost:4319/';
const out = process.argv[3] ?? 'docs/media';
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const status = (page) => page.evaluate(() => window.__appForge.state.status);
async function until(page, want, timeout = 60_000) {
  const t = Date.now();
  while (Date.now() - t < timeout) {
    if ((await status(page)) === want) return;
    await wait(200);
  }
  throw new Error(`status never became ${want}`);
}

// ---------- screenshots ----------
for (const theme of ['dark', 'light']) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: theme,
    deviceScaleFactor: 1,
  });
  await page.goto(base);
  await page.locator('.speed button[data-speed="4"]').click();
  await until(page, 'finished');
  await page.locator('#tree button[data-path="index.html"]').click();
  await wait(600);
  await page.screenshot({ path: `${out}/workspace-${theme}.png` });
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  await page.goto(base);
  await page.getByRole('tab', { name: 'Your key' }).click();
  await wait(500);
  await page.screenshot({ path: `${out}/your-key.png` });
  await page.close();
}
{
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: 'dark',
    deviceScaleFactor: 2,
  });
  await page.goto(base);
  await page.locator('.speed button[data-speed="4"]').click();
  await until(page, 'finished');
  await page.screenshot({ path: `${out}/phone-agent.png` });
  await page.locator('.pane-tabs [data-pane="preview"]').click();
  await wait(500);
  await page.screenshot({ path: `${out}/phone-preview.png` });
  await page.close();
}

// ---------- hero clip: prompt → plan → diffs → preview → Stop → resume ----------
const tmp = `${out}/.video`;
await rm(tmp, { recursive: true, force: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  colorScheme: 'dark',
  recordVideo: { dir: tmp, size: { width: 1440, height: 900 } },
});
const page = await ctx.newPage();
await page.goto(`${base}?mode=demo`);
await wait(1200);
const box = page.locator('#prompt');
await box.fill('');
await box.pressSequentially(
  'A habit tracker with dark mode: add habits, tick them off for each day this week, show streaks, keep it in localStorage.',
  { delay: 22 },
);
await wait(500);
await page.locator('#send').click();
await page.locator('#tree button[data-path="style.css"]').waitFor({ timeout: 30_000 });
await wait(900);
await page.locator('#stop').hover();
await wait(300);
await page.locator('#stop').click();
await until(page, 'stopped');
await wait(1500);
await box.pressSequentially('Continue, and add a weekly completion bar at the top.', { delay: 28 });
await wait(400);
await page.locator('#send').click();
await until(page, 'finished');
await wait(1200);
const app = page.frameLocator('#frame');
const input = app.locator('input[type="text"], input:not([type])').first();
await input.click();
await input.pressSequentially('Read 20 pages', { delay: 45 });
await input.press('Enter');
await wait(700);
await input.pressSequentially('Walk 30 minutes', { delay: 45 });
await input.press('Enter');
await wait(700);
// Tick the days that are already enabled (future days are disabled by the app).
const boxes = app.locator(
  'input[type="checkbox"]:enabled, button[aria-pressed]:enabled, [role="checkbox"]:not([aria-disabled="true"])',
);
const n = Math.min(await boxes.count(), 4);
for (let i = 0; i < n; i++) {
  await boxes
    .nth(i)
    .click({ timeout: 2000 })
    .catch(() => undefined);
  await wait(350);
}
await wait(1800);
await page.close();
await ctx.close();
const [webm] = (await readdir(tmp)).filter((f) => f.endsWith('.webm'));
await rename(`${tmp}/${webm}`, `${out}/hero.webm`);
await rm(tmp, { recursive: true, force: true });
await browser.close();

execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-i',
  `${out}/hero.webm`,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '26',
  '-preset',
  'slow',
  '-movflags',
  '+faststart',
  '-an',
  `${out}/hero.mp4`,
]);
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-i',
  `${out}/hero.mp4`,
  '-vf',
  'setpts=PTS/1.25,fps=8,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
  `${out}/hero.gif`,
]);
await rm(`${out}/hero.webm`);
console.log('media written to', out);
