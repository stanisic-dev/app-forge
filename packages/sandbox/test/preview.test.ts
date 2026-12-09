import { describe, expect, it } from 'vitest';
import {
  PREVIEW_CSP,
  PREVIEW_SANDBOX,
  VirtualFS,
  buildPreview,
  isPreviewMessage,
  findRefs,
  resolveLocal,
} from '../src/index.js';

describe('preview policy', () => {
  it('never grants same-origin and blocks network, frames, forms and base', () => {
    expect(PREVIEW_SANDBOX.split(/\s+/)).toEqual(['allow-scripts', 'allow-forms']);
    expect(PREVIEW_SANDBOX).not.toMatch(/same-origin|modals|popups|top-navigation/);
    for (const d of [
      "default-src 'none'",
      "connect-src 'none'",
      "frame-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
    ]) {
      expect(PREVIEW_CSP).toContain(d);
    }
    expect(PREVIEW_CSP).not.toMatch(/https?:|\*/);
  });
});

describe('buildPreview', () => {
  const fs = new VirtualFS({
    'index.html':
      '<!doctype html><html><head><title>t</title><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://x"><link rel="stylesheet" href="./css/app.css"></head><body><script src="js/app.js"></script><script src="https://cdn.example/lib.js"></script><script src="nope.js"></script></body></html>',
    'css/app.css': 'body{color:red}',
    'js/app.js': 'console.log("</script><b>")',
  });

  it('puts the CSP meta first in head and inlines local files', () => {
    const { html, dropped } = buildPreview(fs);
    const head = html.indexOf('<head>');
    expect(html.indexOf('Content-Security-Policy')).toBeGreaterThan(head);
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<title>'));
    expect(html).toContain('<style data-src="css/app.css">');
    expect(html).toContain('<script data-src="js/app.js">');
    expect(dropped).toEqual(['https://cdn.example/lib.js', 'nope.js']);
  });

  it('cannot be broken out of by inlined text, base or meta refresh', () => {
    const { html } = buildPreview(fs);
    expect(html).toContain('console.log("<\\/script><b>")');
    expect(html).not.toMatch(/<base\b/i);
    expect(html).not.toMatch(/http-equiv="refresh"/i);
    expect(html).not.toContain('cdn.example/lib.js"></script>');
  });

  it('wraps fragments and documents without head', () => {
    expect(buildPreview(new VirtualFS({ 'index.html': '<p>x</p>' })).html).toMatch(
      /^<!doctype html><html><head><meta http-equiv/,
    );
    expect(buildPreview(new VirtualFS({ 'index.html': '<html><body>x</body></html>' })).html).toMatch(
      /<html><head><meta/,
    );
  });

  it('shows a waiting page with the same CSP when the entry is missing', () => {
    const r = buildPreview(new VirtualFS());
    expect(r.html).toContain('Waiting for index.html');
    expect(r.html).toContain(PREVIEW_CSP);
  });
});

describe('helpers', () => {
  it('finds refs with any quoting and resolves relative paths', () => {
    const refs = findRefs(
      `<link href=a.css rel='stylesheet'><link rel="icon" href="i.png"><script type=module src='b.js'></script>`,
    );
    expect(refs.map((r) => `${r.kind}:${r.url}:${r.type ?? ''}`)).toEqual([
      'style:a.css:',
      'script:b.js:module',
    ]);
    expect(resolveLocal('pages/x.html', '../js/a.js?v=1')).toBe('js/a.js');
    expect(resolveLocal('x.html', '/css/a.css')).toBe('css/a.css');
  });
  it('accepts only well-formed bridge messages', () => {
    expect(isPreviewMessage({ type: 'app-forge:preview', level: 'log', text: 'hi' })).toBe(true);
    expect(isPreviewMessage({ type: 'app-forge:preview', level: 'exec', text: 'hi' })).toBe(false);
    expect(isPreviewMessage(null)).toBe(false);
    expect(isPreviewMessage('x')).toBe(false);
  });
});
