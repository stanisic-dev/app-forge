import type { AgentEvent, Recording } from '@app-forge/agent';
import { validateEvents } from '@app-forge/agent';

/** Real gaps longer than this are compressed (model calls take seconds). */
export const MAX_GAP_MS = 1400;
/** Floor so that file diffs stay readable for a moment. */
export const MIN_GAP_MS: Partial<Record<AgentEvent['type'], number>> = {
  file_diff: 420,
  check_result: 500,
  plan: 300,
  note: 450,
};

export function delayFor(prev: AgentEvent | undefined, next: AgentEvent, speed: number): number {
  const real = prev ? Math.max(0, next.at - prev.at) : 0;
  const shaped = Math.max(Math.min(real, MAX_GAP_MS), MIN_GAP_MS[next.type] ?? 60);
  return Math.round(shaped / Math.max(0.25, speed));
}

export function parseRecording(raw: unknown): Recording {
  const r = raw as Partial<Recording> | null;
  if (!r || r.format !== 'app-forge.recording' || r.version !== 1 || !Array.isArray(r.events)) {
    throw new Error('not an app-forge recording (format/version)');
  }
  const problems = validateEvents(r.events);
  if (problems.length) throw new Error(`recording has invalid events: ${problems.slice(0, 3).join('; ')}`);
  return r as Recording;
}

export interface Scheduler {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realScheduler: Scheduler = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface PlayerCallbacks {
  /** One event, in order. */
  onEvent(event: AgentEvent, index: number): void;
  /** Seeking backwards: the UI must clear and will get every event up to the target again. */
  onReset(): void;
  onState?(state: { playing: boolean; index: number; total: number; waitingMs: number }): void;
}

/** Plays recorded events with shaped timing. Pause, step, seek and speed are all supported. */
export class ReplayPlayer {
  readonly events: AgentEvent[];
  speed = 1;
  #index = 0;
  #playing = false;
  #timer: unknown = null;
  readonly #cb: PlayerCallbacks;
  readonly #sched: Scheduler;

  constructor(events: AgentEvent[], cb: PlayerCallbacks, scheduler: Scheduler = realScheduler) {
    this.events = events;
    this.#cb = cb;
    this.#sched = scheduler;
  }

  get index(): number {
    return this.#index;
  }
  get playing(): boolean {
    return this.#playing;
  }
  get finished(): boolean {
    return this.#index >= this.events.length;
  }

  play(): void {
    if (this.#playing) return;
    if (this.finished) this.seek(0);
    this.#playing = true;
    this.#scheduleNext();
  }

  pause(): void {
    this.#playing = false;
    if (this.#timer !== null) this.#sched.clear(this.#timer);
    this.#timer = null;
    this.#notify(0);
  }

  /** Emits the next event immediately. */
  step(): void {
    this.pause();
    this.#emitNext();
    this.#notify(0);
  }

  /** Jumps to `target` (number of events applied). Re-applies from the start when going back. */
  seek(target: number): void {
    const t = Math.max(0, Math.min(this.events.length, Math.round(target)));
    const wasPlaying = this.#playing;
    this.pause();
    if (t < this.#index) {
      this.#index = 0;
      this.#cb.onReset();
    }
    while (this.#index < t) this.#emitNext();
    this.#notify(0);
    if (wasPlaying) this.play();
  }

  #emitNext(): void {
    const e = this.events[this.#index];
    if (!e) return;
    this.#cb.onEvent(e, this.#index);
    this.#index++;
  }

  #scheduleNext(): void {
    if (!this.#playing) return;
    if (this.finished) {
      this.#playing = false;
      this.#notify(0);
      return;
    }
    const next = this.events[this.#index] as AgentEvent;
    const ms = delayFor(this.events[this.#index - 1], next, this.speed);
    this.#notify(ms);
    this.#timer = this.#sched.set(() => {
      this.#timer = null;
      this.#emitNext();
      this.#scheduleNext();
    }, ms);
  }

  #notify(waitingMs: number): void {
    this.#cb.onState?.({ playing: this.#playing, index: this.#index, total: this.events.length, waitingMs });
  }
}
