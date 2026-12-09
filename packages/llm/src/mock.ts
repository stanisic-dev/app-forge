import { AbortedError, throwIfAborted } from './errors.js';
import type { ChatRequest, ChatResult, Provider, Usage } from './types.js';

/** One scripted reply, or a function that builds it from the request (still deterministic). */
export type MockTurn = string | ((req: ChatRequest, index: number) => string);

export interface MockOptions {
  turns: MockTurn[];
  model?: string;
  /** Simulated latency per call. Abort during the wait rejects immediately. */
  delayMs?: number;
  /** Token counts are derived from text length (chars / 4) unless fixed here. */
  usage?: Usage;
}

export class ScriptExhaustedError extends Error {
  override readonly name = 'ScriptExhaustedError';
}

/**
 * A provider that answers from a fixed script. Same script in, same answers out:
 * used by the tests, the e2e suite and the in-browser demo.
 */
export class MockProvider implements Provider {
  readonly id = 'mock';
  readonly model: string;
  readonly calls: ChatRequest[] = [];
  #next = 0;
  readonly #turns: MockTurn[];
  readonly #delayMs: number;
  readonly #usage: Usage | undefined;

  constructor(opts: MockOptions) {
    this.#turns = opts.turns;
    this.model = opts.model ?? 'mock-1';
    this.#delayMs = opts.delayMs ?? 0;
    this.#usage = opts.usage;
  }

  get remaining(): number {
    return this.#turns.length - this.#next;
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    throwIfAborted(req.signal);
    if (this.#delayMs > 0) await sleep(this.#delayMs, req.signal);
    const turn = this.#turns[this.#next];
    if (turn === undefined) throw new ScriptExhaustedError(`mock script exhausted after ${this.#next} turns`);
    const index = this.#next++;
    this.calls.push({ ...req, messages: [...req.messages] });
    const text = typeof turn === 'function' ? turn(req, index) : turn;
    const input = req.messages.reduce((n, m) => n + m.content.length, 0);
    return {
      text,
      model: this.model,
      usage: this.#usage ?? { inputTokens: Math.ceil(input / 4), outputTokens: Math.ceil(text.length / 4) },
      stopReason: 'end',
    };
  }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortedError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortedError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
