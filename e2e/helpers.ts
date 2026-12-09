import { expect, type Page } from '@playwright/test';

export interface AppHandle {
  state: {
    status: string;
    files: Record<string, { content: string | null }>;
    plan: { status: string }[];
    log: { title: string }[];
  };
  mode: string;
}

export async function appState(page: Page): Promise<AppHandle['state']> {
  return page.evaluate(() => (window as unknown as { __appForge: AppHandle }).__appForge.state);
}

/** Fails the test if the page ever opens a native alert/confirm/prompt. */
export function forbidNativeDialogs(page: Page): void {
  page.on('dialog', async (d) => {
    await d.dismiss();
    throw new Error(`native ${d.type()} dialog opened: ${d.message()}`);
  });
}

export async function waitForStatus(page: Page, status: string, timeout = 30_000): Promise<void> {
  await expect.poll(async () => (await appState(page)).status, { timeout }).toBe(status);
}
