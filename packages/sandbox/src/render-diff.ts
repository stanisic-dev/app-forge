import type { Hunk } from './diff.js';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESC[c] ?? c);
}

/**
 * Renders hunks as an HTML table with old/new line numbers. All file text is escaped:
 * a generated file can contain `<script>` and must never run in the host page.
 */
export function renderDiffHtml(hunks: Hunk[]): string {
  if (hunks.length === 0) return '<p class="diff-empty">No changes</p>';
  const rows: string[] = [];
  for (const h of hunks) {
    rows.push(
      `<tr class="diff-hunk"><td colspan="3">@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@</td></tr>`,
    );
    let o = h.oldStart;
    let n = h.newStart;
    for (const l of h.lines) {
      const cls = l.type === '+' ? 'add' : l.type === '-' ? 'del' : 'ctx';
      const oldNo = l.type === '+' ? '' : String(o++);
      const newNo = l.type === '-' ? '' : String(n++);
      rows.push(
        `<tr class="diff-${cls}"><td class="ln">${oldNo}</td><td class="ln">${newNo}</td><td class="code"><span class="sign">${l.type === ' ' ? '' : l.type}</span>${escapeHtml(l.text)}</td></tr>`,
      );
    }
  }
  return `<table class="diff"><tbody>${rows.join('')}</tbody></table>`;
}
