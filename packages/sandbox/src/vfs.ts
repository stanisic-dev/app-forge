/** Limits that keep one generated app small enough for an iframe srcdoc and a model context. */
export const LIMITS = { maxFiles: 40, maxFileBytes: 200_000, maxPathLength: 120 } as const;

const SAFE_PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;

export class PathError extends Error {
  override readonly name = 'PathError';
}

/** `./src//app.js` → `src/app.js`. Rejects absolute paths, `..`, hidden files and odd characters. */
export function normalizePath(input: string): string {
  const parts = input
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p !== '' && p !== '.');
  const path = parts.join('/');
  if (input.trim().startsWith('/')) throw new PathError(`absolute paths are not allowed: ${input}`);
  if (parts.includes('..')) throw new PathError(`".." is not allowed: ${input}`);
  if (!path || path.length > LIMITS.maxPathLength || !SAFE_PATH.test(path)) {
    throw new PathError(`invalid path: ${input}`);
  }
  return path;
}

export interface FileChange {
  path: string;
  before: string | null;
  after: string | null;
}

type Listener = (change: FileChange) => void;

/** An in-memory file tree. Every write and delete is reported to listeners with before/after text. */
export class VirtualFS {
  readonly #files = new Map<string, string>();
  readonly #listeners = new Set<Listener>();

  constructor(initial: Record<string, string> = {}) {
    for (const [p, c] of Object.entries(initial)) this.#files.set(normalizePath(p), c);
  }

  write(path: string, content: string): FileChange {
    const p = normalizePath(path);
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > LIMITS.maxFileBytes)
      throw new PathError(`${p} is ${bytes} bytes, limit ${LIMITS.maxFileBytes}`);
    if (!this.#files.has(p) && this.#files.size >= LIMITS.maxFiles) {
      throw new PathError(`file limit reached (${LIMITS.maxFiles})`);
    }
    const change = { path: p, before: this.#files.get(p) ?? null, after: content };
    this.#files.set(p, content);
    this.#emit(change);
    return change;
  }

  read(path: string): string | undefined {
    return this.#files.get(normalizePath(path));
  }

  has(path: string): boolean {
    return this.#files.has(normalizePath(path));
  }

  delete(path: string): FileChange | null {
    const p = normalizePath(path);
    const before = this.#files.get(p);
    if (before === undefined) return null;
    this.#files.delete(p);
    const change = { path: p, before, after: null };
    this.#emit(change);
    return change;
  }

  /** Sorted list of paths. */
  list(): string[] {
    return [...this.#files.keys()].sort();
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.#files.entries()].sort(([a], [b]) => a.localeCompare(b)));
  }

  /** Replaces the whole tree without emitting change events (used by replay seeking). */
  restore(snapshot: Record<string, string>): void {
    this.#files.clear();
    for (const [p, c] of Object.entries(snapshot)) this.#files.set(normalizePath(p), c);
  }

  onChange(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(change: FileChange): void {
    for (const l of this.#listeners) l(change);
  }
}
