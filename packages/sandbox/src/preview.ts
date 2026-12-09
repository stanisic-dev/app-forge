import { findRefs, isExternal, resolveLocal } from './html.js';
import type { VirtualFS } from './vfs.js';

/**
 * The policy injected into every preview. Generated code may run inline scripts and
 * styles and show data:/blob: images. It cannot load anything, call any network API,
 * submit forms, open frames or navigate the parent.
 */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
].join('; ');

/**
 * Tokens for the iframe `sandbox` attribute. Scripts, plus forms so that `submit` events
 * fire (the CSP `form-action 'none'` still stops any real submission). Never
 * `allow-same-origin`: with it, generated code could reach the host page, its storage
 * and the in-memory key. Never `allow-modals`, `allow-popups` or `allow-top-navigation`.
 */
export const PREVIEW_SANDBOX = 'allow-scripts allow-forms';

/** Message type the preview uses to report console output and errors to the host. */
export const BRIDGE_TYPE = 'app-forge:preview';

export interface PreviewMessage {
  type: typeof BRIDGE_TYPE;
  level: 'log' | 'warn' | 'error';
  text: string;
}

/**
 * Runs before generated code. An opaque-origin frame has no localStorage (access throws),
 * so a small in-memory Storage stands in for it. console output and uncaught errors are
 * forwarded to the host with postMessage; the host checks `event.source` before trusting it.
 */
const BOOTSTRAP = `(() => {
  const make = () => { const m = new Map(); return {
    get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); },
    clear: () => m.clear() }; };
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].length; } catch { Object.defineProperty(window, name, { value: make(), configurable: true }); }
  }
  const send = (level, args) => { try { parent.postMessage({ type: '${BRIDGE_TYPE}', level,
    text: args.map((a) => typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()).join(' ').slice(0, 2000) }, '*'); } catch {} };
  for (const level of ['log', 'warn', 'error']) { const orig = console[level].bind(console);
    console[level] = (...a) => { send(level, a); orig(...a); }; }
  addEventListener('error', (e) => send('error', [e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')]));
  addEventListener('unhandledrejection', (e) => send('error', ['Unhandled rejection: ' + String(e.reason)]));
})();`;

export interface PreviewResult {
  html: string;
  csp: string;
  /** References that could not be inlined (missing or external). They are removed. */
  dropped: string[];
}

/** Escapes text so it cannot close the element it is inlined into. */
function safeInline(code: string, tag: 'script' | 'style'): string {
  return code.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);
}

/**
 * Builds one self-contained HTML document from the virtual FS: local CSS and JS are
 * inlined, external references are dropped, the CSP meta tag and the bootstrap go first.
 * The result is meant for `<iframe sandbox="allow-scripts" srcdoc=...>`.
 */
export function buildPreview(fs: VirtualFS, entry = 'index.html'): PreviewResult {
  const source = fs.read(entry);
  const dropped: string[] = [];
  if (source === undefined) {
    return {
      html: `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"></head><body style="font:14px system-ui;color:#8896a8;background:transparent;display:grid;place-items:center;height:100vh;margin:0">Waiting for ${entry}…</body></html>`,
      csp: PREVIEW_CSP,
      dropped,
    };
  }
  let html = source;
  for (const ref of findRefs(source)) {
    const target = isExternal(ref.url) ? null : resolveLocal(entry, ref.url);
    const content = target ? fs.read(target) : undefined;
    if (content === undefined) {
      dropped.push(ref.url);
      html = html.replace(ref.tag, `<!-- app-forge: dropped ${ref.url.replace(/--/g, '')} -->`);
      continue;
    }
    const inlined =
      ref.kind === 'style'
        ? `<style data-src="${target}">\n${safeInline(content, 'style')}\n</style>`
        : `<script data-src="${target}">\n${safeInline(content, 'script')}\n</script>`;
    html = html.replace(ref.tag, () => inlined);
  }
  // Drop any <base> and any meta refresh: both could navigate away from the srcdoc.
  html = html.replace(/<base\b[^>]*>/gi, '').replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, '');
  const head = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">\n<script>${BOOTSTRAP}</script>`;
  if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${head}`);
  else if (/<html\b[^>]*>/i.test(html))
    html = html.replace(/<html\b[^>]*>/i, (m) => `${m}<head>${head}</head>`);
  else html = `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
  return { html, csp: PREVIEW_CSP, dropped };
}

/** Type guard for messages coming from the preview bridge. */
export function isPreviewMessage(data: unknown): data is PreviewMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    d.type === BRIDGE_TYPE && typeof d.text === 'string' && ['log', 'warn', 'error'].includes(String(d.level))
  );
}
