/** Small, dependency-free helpers for the subset of HTML the agent writes. */

export interface Ref {
  kind: 'script' | 'style';
  tag: string;
  url: string;
  /** For scripts: the `type` attribute, if any. */
  type?: string;
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4]) : undefined;
}

/** `<script src>` and `<link rel=stylesheet href>` references in document order. */
export function findRefs(html: string): Ref[] {
  const refs: Ref[] = [];
  const re = /<script\b[^>]*>\s*<\/script\s*>|<link\b[^>]*>/gi;
  for (const m of html.matchAll(re)) {
    const tag = m[0];
    if (tag.toLowerCase().startsWith('<script')) {
      const src = attr(tag, 'src');
      const type = attr(tag, 'type');
      if (src) refs.push({ kind: 'script', tag, url: src, ...(type ? { type } : {}) });
    } else if ((attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes('stylesheet')) {
      const href = attr(tag, 'href');
      if (href) refs.push({ kind: 'style', tag, url: href });
    }
  }
  return refs;
}

export function isExternal(url: string): boolean {
  return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url.trim());
}

/** Resolves `./app.js` or `js/app.js` relative to the HTML file's folder. */
export function resolveLocal(fromFile: string, url: string): string {
  const clean = url.split(/[?#]/)[0] ?? '';
  const baseParts = fromFile.split('/').slice(0, -1);
  const parts = clean.startsWith('/') ? [] : baseParts;
  for (const seg of clean.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

export function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}
