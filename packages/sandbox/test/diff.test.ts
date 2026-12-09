import { describe, expect, it } from 'vitest';
import {
  diffLines,
  diffStats,
  parsePatch,
  renderDiffHtml,
  toHunks,
  unifiedPatch,
  escapeHtml,
} from '../src/index.js';

function apply(ops: ReturnType<typeof diffLines>, side: 'old' | 'new'): string[] {
  return ops.filter((o) => (side === 'old' ? o.type !== '+' : o.type !== '-')).map((o) => o.text);
}

function lcs(a: string[], b: string[]): number {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i]![j] = a[i - 1] === b[j - 1] ? dp[i - 1]![j - 1]! + 1 : Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
  return dp[a.length]![b.length]!;
}

// Small deterministic PRNG so the property test is reproducible.
function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

describe('diffLines', () => {
  it('handles empty, equal and fully different inputs', () => {
    expect(diffLines('', '')).toEqual([]);
    expect(diffLines('a\nb\n', 'a\nb\n').every((o) => o.type === ' ')).toBe(true);
    expect(diffStats(diffLines('', 'x\ny'))).toEqual({ added: 2, removed: 0 });
    expect(diffStats(diffLines('x\ny', ''))).toEqual({ added: 0, removed: 2 });
  });

  it('reconstructs both sides and is minimal on 300 random cases', () => {
    const r = rng(42);
    for (let c = 0; c < 300; c++) {
      const gen = () => Array.from({ length: Math.floor(r() * 12) }, () => 'abcd'[Math.floor(r() * 4)]!);
      const a = gen();
      const b = gen();
      const ops = diffLines(a.join('\n'), b.join('\n'));
      expect(apply(ops, 'old')).toEqual(a);
      expect(apply(ops, 'new')).toEqual(b);
      const { added, removed } = diffStats(ops);
      expect(added + removed).toBe(a.length + b.length - 2 * lcs(a, b));
    }
  });
});

describe('hunks and patches', () => {
  const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  const after = before.replace('line 3\n', 'line three\n').replace('line 18\n', '');

  it('splits distant changes into separate hunks with context', () => {
    const hunks = toHunks(diffLines(before, after), 2);
    expect(hunks).toHaveLength(2);
    expect(hunks[0]).toMatchObject({ oldStart: 1, newStart: 1 });
    expect(hunks[1]?.lines.filter((l) => l.type === '-').map((l) => l.text)).toEqual(['line 18']);
  });

  it('writes a unified patch that parses back to the same hunks', () => {
    const patch = unifiedPatch('src/a.txt', before, after);
    expect(patch.startsWith('--- a/src/a.txt\n+++ b/src/a.txt\n@@ -1,')).toBe(true);
    expect(parsePatch(patch)).toEqual(toHunks(diffLines(before, after)));
  });

  it('marks new and deleted files with /dev/null', () => {
    expect(unifiedPatch('n.js', null, 'x\n')).toBe('--- /dev/null\n+++ b/n.js\n@@ -0,0 +1,1 @@\n+x\n');
    expect(unifiedPatch('n.js', 'x\n', null)).toContain('+++ /dev/null\n@@ -1,1 +0,0 @@\n-x');
  });
});

describe('renderDiffHtml', () => {
  it('escapes file text and numbers lines per side', () => {
    const html = renderDiffHtml(toHunks(diffLines('<b>old</b>\nsame\n', '<script>x()</script>\nsame\n')));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;x()&lt;/script&gt;');
    expect(html).toContain('<tr class="diff-del"><td class="ln">1</td><td class="ln"></td>');
    expect(html).toContain('<tr class="diff-add"><td class="ln"></td><td class="ln">1</td>');
    expect(html).toContain('<tr class="diff-ctx"><td class="ln">2</td><td class="ln">2</td>');
  });
  it('renders an empty state and escapes quotes', () => {
    expect(renderDiffHtml([])).toContain('No changes');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });
});
