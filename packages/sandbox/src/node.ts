/**
 * Optional Node mode: writes the virtual FS to a temp dir and bundles an entry with esbuild.
 * Used by the recording script and by anyone who wants real module bundling. Never imported
 * by the browser build.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { VirtualFS } from './vfs.js';
import type { CheckResult } from './check.js';

export async function writeToTempDir(fs: VirtualFS): Promise<{ dir: string; dispose: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'app-forge-'));
  for (const [path, content] of Object.entries(fs.snapshot())) {
    const full = join(dir, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }
  return { dir, dispose: () => rm(dir, { recursive: true, force: true }) };
}

/** Bundles `entry` (a JS/TS file) with esbuild; build errors become check problems. */
export async function bundleCheck(fs: VirtualFS, entry: string): Promise<CheckResult & { code?: string }> {
  const esbuild = await import('esbuild');
  const tmp = await writeToTempDir(fs);
  try {
    const out = await esbuild.build({
      entryPoints: [join(tmp.dir, entry)],
      bundle: true,
      write: false,
      format: 'iife',
      logLevel: 'silent',
      absWorkingDir: tmp.dir,
    });
    return { ok: true, problems: [], checked: fs.list().length, code: out.outputFiles[0]?.text ?? '' };
  } catch (err) {
    const errors =
      (err as { errors?: { text: string; location?: { file: string; line: number } }[] }).errors ?? [];
    return {
      ok: false,
      checked: fs.list().length,
      problems: errors.map((e) => ({
        file: e.location?.file ?? entry,
        ...(e.location ? { line: e.location.line } : {}),
        severity: 'error' as const,
        rule: 'esbuild',
        message: e.text,
      })),
    };
  } finally {
    await tmp.dispose();
  }
}
