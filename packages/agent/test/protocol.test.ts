import { describe, expect, it } from 'vitest';
import { parseActions } from '../src/index.js';

describe('parseActions', () => {
  it('parses a typical first reply', () => {
    const text = `Starting with the layout.
<plan>
1. Page skeleton
- Styles
* Logic
</plan>
<write path="index.html">
<!doctype html>
<p>Hi</p>
</write>
<write path='style.css'>
\`\`\`css
p { color: red; }
\`\`\`
</write>
<check/>`;
    const { actions, note } = parseActions(text);
    expect(note).toBe('Starting with the layout.');
    expect(actions).toEqual([
      { kind: 'plan', steps: ['Page skeleton', 'Styles', 'Logic'] },
      { kind: 'write', path: 'index.html', content: '<!doctype html>\n<p>Hi</p>\n' },
      { kind: 'write', path: 'style.css', content: 'p { color: red; }\n' },
      { kind: 'check' },
    ]);
  });

  it('keeps tag-like text inside a file body', () => {
    const { actions } = parseActions('<write path="a.js">const s = "<check/> <plan>";</write>');
    expect(actions).toEqual([{ kind: 'write', path: 'a.js', content: 'const s = "<check/> <plan>";\n' }]);
  });

  it('parses step, read, list, delete and finish', () => {
    const { actions } = parseActions(
      '<read path="a.js"/><list/><delete path="old.js"/><step n="2" status="active"/><step n="2"/><finish>\nA counter.\n</finish>',
    );
    expect(actions).toEqual([
      { kind: 'read', path: 'a.js' },
      { kind: 'list' },
      { kind: 'delete', path: 'old.js' },
      { kind: 'step', n: 2, status: 'active' },
      { kind: 'step', n: 2, status: 'done' },
      { kind: 'finish', summary: 'A counter.' },
    ]);
  });

  it('reports a reply cut off inside a write', () => {
    const { actions } = parseActions('<write path="a.js">ok</write><write path="b.js">const x = 1');
    expect(actions[0]).toMatchObject({ kind: 'write', path: 'a.js' });
    expect(actions[1]).toEqual({
      kind: 'invalid',
      reason: '<write path="b.js"> was not closed (reply cut off?)',
    });
  });

  it('reports missing attributes and empty plans', () => {
    const kinds = parseActions('<write>x</write><read/><delete/><step/><plan>\n</plan>').actions.map((a) =>
      a.kind === 'invalid' ? a.reason : a.kind,
    );
    expect(kinds).toEqual([
      '<write> needs path="..."',
      '<read> needs path="..."',
      '<delete> needs path="..."',
      '<step> needs n="1"',
      '<plan> had no steps',
    ]);
  });

  it('returns only a note when there are no tags', () => {
    expect(parseActions('  Just text.  ')).toEqual({ actions: [], note: 'Just text.' });
  });
});
