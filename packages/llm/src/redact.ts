/** Shows only the shape of a secret: `sk-a…xyz9 (51 chars)`. */
export function redact(secret: string): string {
  if (!secret) return '(empty)';
  if (secret.length <= 8) return `${'•'.repeat(secret.length)} (${secret.length} chars)`;
  return `${secret.slice(0, 4)}…${secret.slice(-4)} (${secret.length} chars)`;
}

/**
 * Holds a user's API key in memory only. It cannot be serialised: JSON.stringify,
 * String() and util.inspect all print a redacted form, so the key cannot end up in
 * logs, events or localStorage by accident.
 */
export class MemoryKey {
  #value: string;
  constructor(value: string) {
    this.#value = value.trim();
  }
  reveal(): string {
    return this.#value;
  }
  clear(): void {
    this.#value = '';
  }
  get empty(): boolean {
    return this.#value.length === 0;
  }
  toJSON(): string {
    return redact(this.#value);
  }
  toString(): string {
    return redact(this.#value);
  }
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `MemoryKey(${redact(this.#value)})`;
  }
}
