import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting, foldGutter, bracketMatching } from '@codemirror/language';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { unifiedMergeView } from '@codemirror/merge';
import { tags as t } from '@lezer/highlight';
import { languageOf } from '../lib/format.js';

// Colours come from CSS variables, so one theme serves dark and light.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--syn-number)' },
  { tag: [t.comment, t.blockComment, t.lineComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.tagName, t.typeName], color: 'var(--syn-tag)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--syn-attr)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-fn)' },
  { tag: [t.className, t.definition(t.variableName)], color: 'var(--syn-def)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '12.5px', background: 'transparent', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
  '.cm-gutters': { background: 'transparent', color: 'var(--text-3)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { background: 'var(--hover)' },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-changedLine': { background: 'var(--add-bg) !important' },
  '.cm-changedText': { background: 'var(--add-strong) !important' },
  '.cm-deletedChunk': { background: 'var(--del-bg) !important' },
  '.cm-deletedChunk del, .cm-deletedText': {
    background: 'var(--del-strong) !important',
    textDecoration: 'none',
  },
  '.cm-insertedLine': { background: 'var(--add-bg) !important' },
  '.cm-changeGutter': { width: '3px', paddingLeft: '0' },
  '.cm-changedLineGutter': { background: 'var(--add)' },
});

function lang(path: string): Extension[] {
  const l = languageOf(path);
  if (l === 'html') return [html()];
  if (l === 'css') return [css()];
  if (l === 'javascript') return [javascript()];
  return [];
}

export function mountEditor(
  parent: HTMLElement,
  path: string,
  doc: string,
  original: string | null,
  mode: 'diff' | 'code',
): EditorView {
  const extensions: Extension[] = [
    lineNumbers(),
    foldGutter(),
    highlightActiveLine(),
    EditorView.lineWrapping,
    bracketMatching(),
    syntaxHighlighting(highlight),
    theme,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.contentAttributes.of({ 'aria-label': `${path} (read only)` }),
    ...lang(path),
  ];
  if (mode === 'diff') {
    extensions.push(
      unifiedMergeView({
        original: original ?? '',
        mergeControls: false,
        highlightChanges: true,
        gutter: true,
      }),
    );
  }
  return new EditorView({ parent, state: EditorState.create({ doc, extensions }) });
}
