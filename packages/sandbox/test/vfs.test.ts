import { describe, expect, it } from 'vitest';
import { LIMITS, PathError, VirtualFS, normalizePath } from '../src/index.js';

describe('normalizePath', () => {
  it('cleans relative paths', () => {
    expect(normalizePath('./src//app.js')).toBe('src/app.js');
    expect(normalizePath('css\\style.css')).toBe('css/style.css');
  });
  it.each(['/etc/passwd', '../x.js', 'a/../../b', '', '.env', 'a b.js', 'x/<y>.js'])('rejects %j', (p) => {
    expect(() => normalizePath(p)).toThrow(PathError);
  });
});

describe('VirtualFS', () => {
  it('reports before/after on write and delete', () => {
    const fs = new VirtualFS();
    const seen: unknown[] = [];
    const off = fs.onChange((c) => seen.push(c));
    expect(fs.write('a.txt', '1')).toEqual({ path: 'a.txt', before: null, after: '1' });
    fs.write('./a.txt', '2');
    expect(fs.delete('a.txt')).toEqual({ path: 'a.txt', before: '2', after: null });
    expect(fs.delete('a.txt')).toBeNull();
    off();
    fs.write('b.txt', 'x');
    expect(seen).toHaveLength(3);
  });

  it('lists sorted and snapshots/restores without events', () => {
    const fs = new VirtualFS({ 'z.js': '1', 'a.css': '2' });
    expect(fs.list()).toEqual(['a.css', 'z.js']);
    const snap = fs.snapshot();
    let events = 0;
    fs.onChange(() => events++);
    fs.restore({ 'only.html': '<p>' });
    expect(fs.list()).toEqual(['only.html']);
    expect(events).toBe(0);
    fs.restore(snap);
    expect(fs.read('z.js')).toBe('1');
    expect(fs.has('only.html')).toBe(false);
  });

  it('enforces file size and count limits', () => {
    const fs = new VirtualFS();
    expect(() => fs.write('big.js', 'x'.repeat(LIMITS.maxFileBytes + 1))).toThrow(/limit/);
    for (let i = 0; i < LIMITS.maxFiles; i++) fs.write(`f${i}.js`, '');
    expect(() => fs.write('one-more.js', '')).toThrow(/file limit/);
    expect(() => fs.write('f0.js', 'overwrite is fine')).not.toThrow();
  });
});
