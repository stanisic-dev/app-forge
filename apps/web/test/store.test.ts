import { describe, expect, it } from 'vitest';
import { fileTree, initialState, reduce, reduceAll, snapshot } from '../src/lib/store.js';
import { formatClock, formatTokens, formatUsd, languageOf } from '../src/lib/format.js';
import { makeRecording } from './fixture.js';

describe('UI store', () => {
  it('folds a real event stream into plan, files, log and usage', async () => {
    const rec = await makeRecording();
    const s = reduceAll(rec.events, { input: 3, output: 15 });
    expect(s.status).toBe('finished');
    expect(s.plan.map((p) => p.status)).toEqual(['done', 'done']);
    expect(Object.keys(snapshot(s)).sort()).toEqual(['app.js', 'index.html', 'style.css']);
    expect(s.files['app.js']).toMatchObject({
      content: 'let n = 2;\n',
      before: 'let n = 1;\n',
      changes: 2,
      added: 1,
      removed: 1,
    });
    expect(s.files['style.css']).toMatchObject({ before: null, content: 'p{color:blue}\n', changes: 3 });
    expect(s.lastCheck?.ok).toBe(true);
    expect(s.usage.inputTokens).toBeGreaterThan(0);
    expect(s.costUsd).toBeGreaterThan(0);
    expect(s.fileVersion).toBe(6);
    const titles = s.log.map((l) => l.title);
    expect(titles[0]).toBe('New run');
    expect(titles).toContain('Agent');
    expect(titles).toContain('Deleted style.css');
    expect(titles.at(-1)).toBe('Finished');
  });

  it('does not mutate the previous state', async () => {
    const rec = await makeRecording();
    const s0 = initialState();
    const s1 = reduce(s0, rec.events[0]!);
    expect(s0.runs).toEqual([]);
    expect(s1.runs).toHaveLength(1);
  });

  it('maps cancel, cap and error to statuses and logs check failures', () => {
    const base = { v: 1 as const, runId: 'r', at: 0 };
    let s = reduce(initialState(), {
      ...base,
      seq: 0,
      type: 'done',
      reason: 'cancelled',
      summary: 's',
      iterations: 1,
    });
    expect(s.status).toBe('stopped');
    s = reduce(s, { ...base, seq: 1, type: 'done', reason: 'max_iterations', summary: 's', iterations: 1 });
    expect(s.status).toBe('capped');
    s = reduce(s, { ...base, seq: 2, type: 'error', message: 'nope', retryable: false });
    expect(s.status).toBe('error');
    s = reduce(s, {
      ...base,
      seq: 3,
      type: 'check_result',
      ok: false,
      summary: 'x',
      problems: [
        { file: 'a', severity: 'error', rule: 'r', message: 'm' },
        { file: 'a', severity: 'error', rule: 'r', message: 'm' },
      ],
    });
    expect(s.log.at(-1)?.title).toBe('Checks failed: 2 errors');
    s = reduce(s, {
      ...base,
      seq: 4,
      type: 'check_result',
      ok: true,
      summary: 'x',
      problems: [{ file: 'a', severity: 'warning', rule: 'r', message: 'm' }],
    });
    expect(s.log.at(-1)?.title).toBe('Checks passed with 1 warning');
    s = reduce(s, { ...base, seq: 5, type: 'file_read', path: 'a.js', found: false });
    expect(s.log.at(-1)).toMatchObject({ kind: 'read', ok: false });
  });

  it('lists folders first with depth', () => {
    const base = {
      v: 1 as const,
      runId: 'r',
      at: 0,
      type: 'file_diff' as const,
      change: 'create' as const,
      patch: '',
      added: 1,
      removed: 0,
    };
    let s = initialState();
    s = reduce(s, { ...base, seq: 0, path: 'index.html', content: 'a' });
    s = reduce(s, { ...base, seq: 1, path: 'js/app.js', content: 'b' });
    s = reduce(s, { ...base, seq: 2, path: 'gone.css', content: null, change: 'delete' });
    expect(fileTree(s).map((f) => `${f.depth}:${f.name}`)).toEqual([
      '1:app.js',
      '0:gone.css',
      '0:index.html',
    ]);
    expect(snapshot(s)).toEqual({ 'index.html': 'a', 'js/app.js': 'b' });
  });
});

describe('format', () => {
  it('formats tokens, money, time and languages', () => {
    expect([formatTokens(999), formatTokens(1234), formatTokens(54321), formatTokens(2_500_000)]).toEqual([
      '999',
      '1.2k',
      '54k',
      '2.50M',
    ]);
    expect([formatUsd(0), formatUsd(0.004), formatUsd(1.234)]).toEqual(['$0.00', '<$0.01', '$1.23']);
    expect(formatClock(125_000)).toBe('2:05');
    expect(['a.html', 'b.css', 'c.js', 'd.ts', 'e.md'].map(languageOf)).toEqual([
      'html',
      'css',
      'javascript',
      'javascript',
      'text',
    ]);
  });
});
