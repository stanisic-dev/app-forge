import { describe, expect, it } from 'vitest';
import { VirtualFS, formatProblems, runChecks } from '../src/index.js';

const page = (body: string) =>
  `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body>${body}<script src="app.js"></script></body></html>`;

describe('runChecks', () => {
  it('passes a small valid app', () => {
    const fs = new VirtualFS({
      'index.html': page('<h1>Hi</h1>'),
      'style.css': 'h1{color:red}',
      'app.js': 'let a = 1;',
    });
    const r = runChecks(fs);
    expect(r).toMatchObject({ ok: true, problems: [], checked: 3 });
    expect(formatProblems(r)).toBe('All checks passed (3 files).');
  });

  it('reports a missing entry, a missing file and a JS syntax error with a line', () => {
    const fs = new VirtualFS({ 'main.html': '<html><body></body></html>', 'app.js': 'const x = ;\n' });
    expect(runChecks(fs).problems.map((p) => p.rule)).toContain('entry');
    fs.write('index.html', page(''));
    const r = runChecks(fs);
    expect(r.ok).toBe(false);
    const rules = r.problems.map((p) => `${p.rule}:${p.file}:${p.line ?? ''}`);
    expect(rules).toContain('missing-file:index.html:1');
    expect(rules).toContain('syntax:app.js:1');
    expect(formatProblems(r)).toMatch(/ERROR app\.js:1 \[syntax\]/);
  });

  it('rejects modules, external URLs, eval and native dialogs', () => {
    const fs = new VirtualFS({
      'index.html':
        '<html><body><script src="https://cdn.example.com/x.js"></script><script type="module" src="m.js"></script><script>alert(1)</script></body></html>',
      'm.js': 'import x from "./y.js";',
      'e.js': 'eval("1"); new Function("x");',
    });
    const rules = runChecks(fs).problems.map((p) => p.rule);
    expect(rules).toEqual(
      expect.arrayContaining(['no-external', 'no-modules', 'no-native-dialog', 'no-eval']),
    );
  });

  it('warns but does not fail on network calls and @import', () => {
    const fs = new VirtualFS({
      'index.html': page(''),
      'app.js': 'fetch("/api")',
      'style.css': '@import url(x.css);\na{}',
    });
    const r = runChecks(fs);
    expect(r.ok).toBe(true);
    expect(r.problems.map((p) => `${p.severity}:${p.rule}`)).toEqual([
      'warning:no-network',
      'warning:no-import',
    ]);
  });

  it('finds unbalanced CSS braces and ignores braces in strings and comments', () => {
    expect(runChecks(new VirtualFS({ 'index.html': page(''), 'app.js': '', 'style.css': 'a{}}' })).ok).toBe(
      false,
    );
    expect(runChecks(new VirtualFS({ 'index.html': page(''), 'app.js': '', 'style.css': 'a{' })).ok).toBe(
      false,
    );
    const fine = 'a::after{content:"}"} /* { */ b{}';
    expect(runChecks(new VirtualFS({ 'index.html': page(''), 'app.js': '', 'style.css': fine })).ok).toBe(
      true,
    );
  });

  it('warns about a document without html/body', () => {
    const r = runChecks(new VirtualFS({ 'index.html': '<p>bare</p>' }));
    expect(r.problems[0]).toMatchObject({ severity: 'warning', rule: 'html-structure' });
  });
});
