import type { Problem } from '@app-forge/sandbox';
import type { Usage } from '@app-forge/llm';

/** Version of the event protocol. Bump on any breaking change to the shapes below. */
export const PROTOCOL_VERSION = 1;

export interface PlanStep {
  id: number;
  title: string;
  status: 'pending' | 'active' | 'done';
}

interface Base {
  v: typeof PROTOCOL_VERSION;
  runId: string;
  /** Monotonic per session, so events from several runs can be merged and replayed in order. */
  seq: number;
  /** Milliseconds since the session started. Replay uses it for timing. */
  at: number;
}

export type AgentEventBody =
  | { type: 'run_start'; prompt: string; resumed: boolean; maxIterations: number; model: string }
  | { type: 'iteration'; n: number }
  | { type: 'plan'; steps: PlanStep[] }
  | { type: 'note'; text: string }
  | {
      type: 'file_diff';
      path: string;
      change: 'create' | 'modify' | 'delete';
      patch: string;
      added: number;
      removed: number;
      /** Full text after the change (null for delete): lets a replay rebuild the file tree. */
      content: string | null;
    }
  | { type: 'file_read'; path: string; found: boolean }
  | { type: 'check_result'; ok: boolean; problems: Problem[]; summary: string }
  | { type: 'usage'; usage: Usage; total: Usage; model: string }
  | { type: 'done'; reason: 'finished' | 'cancelled' | 'max_iterations'; summary: string; iterations: number }
  | { type: 'error'; message: string; retryable: boolean };

export type AgentEvent = Base & AgentEventBody;
export type AgentEventType = AgentEventBody['type'];

/** A recorded session: what the Replay mode plays and the e2e suite checks against. */
export interface Recording {
  format: 'app-forge.recording';
  version: typeof PROTOCOL_VERSION;
  title: string;
  model: string;
  recordedAt: string;
  prompts: string[];
  events: AgentEvent[];
}

const TYPES: ReadonlySet<string> = new Set([
  'run_start',
  'iteration',
  'plan',
  'note',
  'file_diff',
  'file_read',
  'check_result',
  'usage',
  'done',
  'error',
]);

/** Structural validation for events read from a file or the wire. Returns a list of problems. */
export function validateEvents(events: unknown[]): string[] {
  const errors: string[] = [];
  let lastSeq = -1;
  let lastAt = -1;
  events.forEach((raw, i) => {
    const e = raw as Partial<AgentEvent> | null;
    if (!e || typeof e !== 'object') return errors.push(`#${i}: not an object`);
    if (e.v !== PROTOCOL_VERSION) errors.push(`#${i}: unsupported version ${String(e.v)}`);
    if (!TYPES.has(String(e.type))) errors.push(`#${i}: unknown type ${String(e.type)}`);
    if (typeof e.seq !== 'number' || e.seq <= lastSeq) errors.push(`#${i}: seq must increase`);
    if (typeof e.at !== 'number' || e.at < lastAt) errors.push(`#${i}: at must not decrease`);
    if (typeof e.runId !== 'string' || !e.runId) errors.push(`#${i}: missing runId`);
    lastSeq = typeof e.seq === 'number' ? e.seq : lastSeq;
    lastAt = typeof e.at === 'number' ? e.at : lastAt;
    return undefined;
  });
  return errors;
}
