/**
 * The text action protocol. The model answers in plain text with a few XML-like tags.
 * File bodies are raw text between <write> tags, so the model never has to escape code
 * inside JSON. Works with any chat endpoint, with or without native tool calling.
 */
export type Action =
  | { kind: 'plan'; steps: string[] }
  | { kind: 'step'; n: number; status: 'active' | 'done' }
  | { kind: 'write'; path: string; content: string }
  | { kind: 'delete'; path: string }
  | { kind: 'read'; path: string }
  | { kind: 'list' }
  | { kind: 'check' }
  | { kind: 'finish'; summary: string }
  | { kind: 'invalid'; reason: string };

export interface Parsed {
  actions: Action[];
  /** Text outside of any tag, trimmed. Shown as the agent's note. */
  note: string;
}

const OPEN = /<(plan|write|delete|read|list|check|step|finish)\b([^>]*?)(\/?)>/g;

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? (m[2] ?? m[3]) : undefined;
}

/** Removes one wrapping ``` fence if the model put the file body in a code block anyway. */
function unfence(body: string): string {
  const m = /^\s*```[\w-]*\n([\s\S]*?)\n?```\s*$/.exec(body);
  return m ? `${m[1]}\n` : body;
}

function fileBody(raw: string): string {
  let body = raw.startsWith('\n') ? raw.slice(1) : raw;
  body = unfence(body);
  if (body.length > 0 && !body.endsWith('\n')) body += '\n';
  return body;
}

export function parseActions(text: string): Parsed {
  const actions: Action[] = [];
  const noteParts: string[] = [];
  let cursor = 0;
  OPEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OPEN.exec(text))) {
    const [whole, tag = '', attrs = '', selfClosing] = m;
    noteParts.push(text.slice(cursor, m.index));
    const afterOpen = m.index + whole.length;
    const needsBody = tag === 'plan' || tag === 'write' || tag === 'finish';
    let body = '';
    let end = afterOpen;
    if (needsBody && !selfClosing) {
      const close = text.indexOf(`</${tag}>`, afterOpen);
      if (close === -1) {
        const path = attr(attrs, 'path');
        actions.push({
          kind: 'invalid',
          reason: `<${tag}${path ? ` path="${path}"` : ''}> was not closed (reply cut off?)`,
        });
        cursor = text.length;
        OPEN.lastIndex = text.length;
        break;
      }
      body = text.slice(afterOpen, close);
      end = close + tag.length + 3;
    }
    cursor = end;
    OPEN.lastIndex = end;
    switch (tag) {
      case 'plan': {
        const steps = body
          .split('\n')
          .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
          .filter(Boolean);
        actions.push(
          steps.length ? { kind: 'plan', steps } : { kind: 'invalid', reason: '<plan> had no steps' },
        );
        break;
      }
      case 'write': {
        const path = attr(attrs, 'path');
        actions.push(
          path
            ? { kind: 'write', path, content: fileBody(body) }
            : { kind: 'invalid', reason: '<write> needs path="..."' },
        );
        break;
      }
      case 'delete':
      case 'read': {
        const path = attr(attrs, 'path');
        actions.push(path ? { kind: tag, path } : { kind: 'invalid', reason: `<${tag}> needs path="..."` });
        break;
      }
      case 'step': {
        const n = Number(attr(attrs, 'n'));
        const status = attr(attrs, 'status') === 'active' ? 'active' : 'done';
        actions.push(
          Number.isInteger(n) && n > 0
            ? { kind: 'step', n, status }
            : { kind: 'invalid', reason: '<step> needs n="1"' },
        );
        break;
      }
      case 'list':
      case 'check':
        actions.push({ kind: tag });
        break;
      case 'finish':
        actions.push({ kind: 'finish', summary: body.trim() });
        break;
    }
  }
  noteParts.push(text.slice(cursor));
  const note = noteParts
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { actions, note };
}
