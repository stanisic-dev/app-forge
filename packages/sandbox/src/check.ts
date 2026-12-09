import { parse } from 'acorn';
import { findRefs, isExternal, lineOf, resolveLocal } from './html.js';
import type { VirtualFS } from './vfs.js';

export interface Problem {
  file: string;
  line?: number;
  severity: 'error' | 'warning';
  rule: string;
  message: string;
}

export interface CheckResult {
  ok: boolean;
  problems: Problem[];
  /** Number of files that were checked. */
  checked: number;
}

export interface CheckOptions {
  entry?: string;
}

const FORBIDDEN: { re: RegExp; rule: string; message: string }[] = [
  { re: /\beval\s*\(/, rule: 'no-eval', message: 'eval() is not allowed' },
  { re: /\bnew\s+Function\s*\(/, rule: 'no-eval', message: 'new Function() is not allowed' },
  {
    re: /\b(alert|confirm|prompt)\s*\(/,
    rule: 'no-native-dialog',
    message: 'use an in-page modal instead of a native dialog',
  },
  { re: /\bdocument\.write\s*\(/, rule: 'no-document-write', message: 'document.write() is not allowed' },
];

function checkJs(file: string, code: string, problems: Problem[]): void {
  try {
    parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: false });
  } catch (err) {
    const e = err as { message?: string; loc?: { line: number } };
    const message = e.message ?? 'syntax error';
    if (/'import' and 'export' may appear only with 'sourceType: module'/.test(message)) {
      problems.push({
        file,
        ...(e.loc ? { line: e.loc.line } : {}),
        severity: 'error',
        rule: 'no-modules',
        message: 'the preview runs plain scripts: use globals instead of import/export',
      });
    } else {
      problems.push({
        file,
        ...(e.loc ? { line: e.loc.line } : {}),
        severity: 'error',
        rule: 'syntax',
        message,
      });
    }
  }
  for (const f of FORBIDDEN) {
    const m = f.re.exec(code);
    if (m)
      problems.push({
        file,
        line: lineOf(code, m.index),
        severity: 'error',
        rule: f.rule,
        message: f.message,
      });
  }
  if (/\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(/.test(code)) {
    problems.push({
      file,
      severity: 'warning',
      rule: 'no-network',
      message: 'network calls are blocked by the preview CSP (connect-src none)',
    });
  }
}

function checkCss(file: string, css: string, problems: Problem[]): void {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  let depth = 0;
  for (let i = 0; i < stripped.length; i++) {
    const c = stripped[i];
    if (c === '{') depth++;
    if (c === '}') depth--;
    if (depth < 0) {
      problems.push({
        file,
        line: lineOf(stripped, i),
        severity: 'error',
        rule: 'css-braces',
        message: 'unexpected "}"',
      });
      return;
    }
  }
  if (depth !== 0) problems.push({ file, severity: 'error', rule: 'css-braces', message: 'unclosed "{"' });
  if (/@import\s/.test(stripped)) {
    problems.push({
      file,
      severity: 'warning',
      rule: 'no-import',
      message: '@import is not inlined by the preview',
    });
  }
}

function checkHtml(file: string, html: string, fs: VirtualFS, problems: Problem[]): void {
  if (!/<html[\s>]/i.test(html) || !/<body[\s>]/i.test(html)) {
    problems.push({ file, severity: 'warning', rule: 'html-structure', message: 'missing <html> or <body>' });
  }
  for (const ref of findRefs(html)) {
    const line = lineOf(html, html.indexOf(ref.tag));
    if (isExternal(ref.url)) {
      problems.push({
        file,
        line,
        severity: 'error',
        rule: 'no-external',
        message: `${ref.url} is external; the preview allows local files only`,
      });
      continue;
    }
    const target = resolveLocal(file, ref.url);
    if (!fs.has(target)) {
      problems.push({
        file,
        line,
        severity: 'error',
        rule: 'missing-file',
        message: `${ref.url} does not exist`,
      });
    }
    if (ref.kind === 'script' && ref.type === 'module') {
      problems.push({
        file,
        line,
        severity: 'error',
        rule: 'no-modules',
        message: 'type="module" is not supported in the preview',
      });
    }
  }
  const inline = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.matchAll(inline)) {
    const body = m[1] ?? '';
    if (body.trim()) checkJs(`${file} (inline script)`, body, problems);
  }
}

/** Fast static checks that run anywhere (browser or Node). This is what `run_check` reports. */
export function runChecks(fs: VirtualFS, opts: CheckOptions = {}): CheckResult {
  const entry = opts.entry ?? 'index.html';
  const problems: Problem[] = [];
  const files = fs.list();
  if (!fs.has(entry)) {
    problems.push({ file: entry, severity: 'error', rule: 'entry', message: `${entry} is missing` });
  }
  for (const file of files) {
    const text = fs.read(file) ?? '';
    if (file.endsWith('.js')) checkJs(file, text, problems);
    else if (file.endsWith('.css')) checkCss(file, text, problems);
    else if (file.endsWith('.html')) checkHtml(file, text, fs, problems);
  }
  return { ok: !problems.some((p) => p.severity === 'error'), problems, checked: files.length };
}

export function formatProblems(result: CheckResult): string {
  if (result.problems.length === 0) return `All checks passed (${result.checked} files).`;
  return result.problems
    .map((p) => `${p.severity.toUpperCase()} ${p.file}${p.line ? `:${p.line}` : ''} [${p.rule}] ${p.message}`)
    .join('\n');
}
