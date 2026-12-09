import type { ChatMessage, Provider } from '@app-forge/llm';
import { VirtualFS, type CheckResult } from '@app-forge/sandbox';
import { runAgent, type RunResult } from './agent.js';
import type { AgentEvent } from './events.js';

export interface SessionOptions {
  provider: Provider;
  fs?: VirtualFS;
  maxIterations?: number;
  check?: (fs: VirtualFS) => CheckResult | Promise<CheckResult>;
  retryDelayMs?: number;
  actionDelayMs?: number;
}

/**
 * A conversation with the agent over one file tree. `send` while a run is active stops
 * that run first (interrupt), then starts the new instruction with the full history, so
 * the model sees what happened before and continues from the current files.
 */
export class Session {
  readonly fs: VirtualFS;
  readonly history: ChatMessage[] = [];
  readonly events: AgentEvent[] = [];
  provider: Provider;
  readonly #listeners = new Set<(e: AgentEvent) => void>();
  readonly #seq = { next: 0 };
  readonly #t0 = Date.now();
  readonly #opts: SessionOptions;
  #controller: AbortController | null = null;
  #current: Promise<RunResult> | null = null;
  #runs = 0;

  constructor(opts: SessionOptions) {
    this.#opts = opts;
    this.provider = opts.provider;
    this.fs = opts.fs ?? new VirtualFS();
  }

  get running(): boolean {
    return this.#current !== null;
  }

  subscribe(listener: (e: AgentEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Starts a run. If one is active it is stopped first and awaited. */
  async send(instruction: string): Promise<RunResult> {
    if (this.#current) await this.stop();
    const controller = new AbortController();
    this.#controller = controller;
    const run = runAgent({
      provider: this.provider,
      fs: this.fs,
      instruction,
      history: this.history,
      signal: controller.signal,
      runId: `run-${++this.#runs}`,
      clock: () => Date.now() - this.#t0,
      seq: this.#seq,
      ...(this.#opts.maxIterations !== undefined ? { maxIterations: this.#opts.maxIterations } : {}),
      ...(this.#opts.check ? { check: this.#opts.check } : {}),
      ...(this.#opts.retryDelayMs !== undefined ? { retryDelayMs: this.#opts.retryDelayMs } : {}),
      ...(this.#opts.actionDelayMs !== undefined ? { actionDelayMs: this.#opts.actionDelayMs } : {}),
      onEvent: (e) => {
        this.events.push(e);
        for (const l of this.#listeners) l(e);
      },
    });
    this.#current = run;
    try {
      return await run;
    } finally {
      if (this.#current === run) {
        this.#current = null;
        this.#controller = null;
      }
    }
  }

  /** Aborts the active run and waits until it has emitted its `done` event. */
  async stop(): Promise<void> {
    const run = this.#current;
    this.#controller?.abort();
    if (run) await run.catch(() => undefined);
  }
}
