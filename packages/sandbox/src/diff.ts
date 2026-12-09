export type LineOp = { type: ' ' | '+' | '-'; text: string };

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: LineOp[];
}

export interface DiffStats {
  added: number;
  removed: number;
}

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Myers O(ND) line diff. Returns the full edit script in order. */
export function diffLines(before: string, after: string): LineOp[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max;
  let v = new Array<number>(2 * max + 2).fill(0);
  const trace: number[][] = [];
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    const next = v.slice();
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && (v[offset + k - 1] ?? 0) < (v[offset + k + 1] ?? 0)))
        x = v[offset + k + 1] ?? 0;
      else x = (v[offset + k - 1] ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      next[offset + k] = x;
      if (x >= n && y >= m) {
        trace.push(next);
        v = next;
        break outer;
      }
    }
    v = next;
  }
  // Backtrack through the saved V arrays.
  const ops: LineOp[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 2; d >= 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d] ?? [];
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && (vd[offset + k - 1] ?? 0) < (vd[offset + k + 1] ?? 0))) prevK = k + 1;
    else prevK = k - 1;
    const prevX = vd[offset + prevK] ?? 0;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push({ type: ' ', text: a[x - 1] ?? '' });
      x--;
      y--;
    }
    if (d === 0) break;
    if (x === prevX) ops.push({ type: '+', text: b[prevY] ?? '' });
    else ops.push({ type: '-', text: a[prevX] ?? '' });
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    ops.push({ type: ' ', text: a[x - 1] ?? '' });
    x--;
    y--;
  }
  return ops.reverse();
}

/** Groups an edit script into unified-diff hunks with `context` unchanged lines around each change. */
export function toHunks(ops: LineOp[], context = 3): Hunk[] {
  const hunks: Hunk[] = [];
  const changed = ops.map((o) => o.type !== ' ');
  let i = 0;
  let oldLine = 1;
  let newLine = 1;
  const positions = ops.map((o) => {
    const pos = { old: oldLine, new: newLine };
    if (o.type !== '+') oldLine++;
    if (o.type !== '-') newLine++;
    return pos;
  });
  while (i < ops.length) {
    if (!changed[i]) {
      i++;
      continue;
    }
    const start = Math.max(0, i - context);
    let end = i;
    // Extend while the next change is within 2*context lines.
    for (let j = i; j < ops.length; j++) {
      if (changed[j]) end = j;
      else if (j - end > context * 2) break;
    }
    const stop = Math.min(ops.length, end + context + 1);
    const lines = ops.slice(start, stop);
    const first = positions[start] ?? { old: 1, new: 1 };
    hunks.push({
      oldStart: first.old,
      newStart: first.new,
      oldLines: lines.filter((l) => l.type !== '+').length,
      newLines: lines.filter((l) => l.type !== '-').length,
      lines,
    });
    i = stop;
  }
  return hunks;
}

export function diffStats(ops: LineOp[]): DiffStats {
  return {
    added: ops.filter((o) => o.type === '+').length,
    removed: ops.filter((o) => o.type === '-').length,
  };
}

/** A standard unified patch. `before === null` means a new file. */
export function unifiedPatch(path: string, before: string | null, after: string | null, context = 3): string {
  const hunks = toHunks(diffLines(before ?? '', after ?? ''), context);
  const header = [
    `--- ${before === null ? '/dev/null' : `a/${path}`}`,
    `+++ ${after === null ? '/dev/null' : `b/${path}`}`,
  ];
  const body = hunks.flatMap((h) => [
    `@@ -${h.oldLines === 0 ? h.oldStart - 1 : h.oldStart},${h.oldLines} +${h.newLines === 0 ? h.newStart - 1 : h.newStart},${h.newLines} @@`,
    ...h.lines.map((l) => `${l.type}${l.text}`),
  ]);
  return [...header, ...body].join('\n') + '\n';
}

/** Parses the hunks of a unified patch back (used by the UI to render recorded diffs). */
export function parsePatch(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  let current: Hunk | null = null;
  for (const line of patch.split('\n')) {
    const m = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/.exec(line);
    if (m) {
      current = {
        oldStart: Math.max(1, Number(m[1])),
        oldLines: Number(m[2]),
        newStart: Math.max(1, Number(m[3])),
        newLines: Number(m[4]),
        lines: [],
      };
      hunks.push(current);
      continue;
    }
    if (!current || line.startsWith('---') || line.startsWith('+++')) continue;
    const type = line[0];
    if (type === ' ' || type === '+' || type === '-') current.lines.push({ type, text: line.slice(1) });
  }
  return hunks;
}
