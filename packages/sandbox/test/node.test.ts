import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { VirtualFS } from '../src/index.js';
import { bundleCheck, writeToTempDir } from '../src/node.js';

describe('node mode', () => {
  it('writes the tree to a temp dir and removes it', async () => {
    const tmp = await writeToTempDir(new VirtualFS({ 'a/b.js': 'x' }));
    expect(existsSync(`${tmp.dir}/a/b.js`)).toBe(true);
    await tmp.dispose();
    expect(existsSync(tmp.dir)).toBe(false);
  });

  it('bundles modules with esbuild and reports build errors as problems', async () => {
    const ok = await bundleCheck(
      new VirtualFS({
        'main.js': 'import { n } from "./n.js"; console.log(n);',
        'n.js': 'export const n = 2;',
      }),
      'main.js',
    );
    expect(ok.ok).toBe(true);
    expect(ok.code).toContain('console.log');
    const bad = await bundleCheck(
      new VirtualFS({ 'main.js': 'import { n } from "./missing.js";' }),
      'main.js',
    );
    expect(bad.ok).toBe(false);
    expect(bad.problems[0]?.rule).toBe('esbuild');
  });
});
