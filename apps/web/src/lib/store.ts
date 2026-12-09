import type { AgentEvent, PlanStep } from '@app-forge/agent';
import { costUsd, type Price, type Usage } from '@app-forge/llm';
import type { Problem } from '@app-forge/sandbox';

export type RunStatus = 'idle' | 'running' | 'stopped' | 'finished' | 'error' | 'capped';

export interface FileState {
  path: string;
  /** null once deleted */
  content: string | null;
  /** Text before the most recent change (null when the file was created by it). */
  before: string | null;
  added: number;
  removed: number;
  changes: number;
  lastPatch: string;
  lastSeq: number;
}

export interface LogEntry {
  seq: number;
  at: number;
  runId: string;
  kind: 'run' | 'iteration' | 'note' | 'file' | 'read' | 'check' | 'done' | 'error';
  title: string;
  detail?: string;
  ok?: boolean;
  path?: string;
  patch?: string;
}

export interface UiState {
  status: RunStatus;
  runs: { runId: string; prompt: string; resumed: boolean }[];
  plan: PlanStep[];
  files: Record<string, FileState>;
  log: LogEntry[];
  lastCheck: { ok: boolean; summary: string; problems: Problem[] } | null;
  usage: Usage;
  costUsd: number;
  model: string;
  iteration: number;
  maxIterations: number;
  /** Bumps on every file change; the preview rebuilds when it moves. */
  fileVersion: number;
  lastSeq: number;
}

export function initialState(): UiState {
  return {
    status: 'idle',
    runs: [],
    plan: [],
    files: {},
    log: [],
    lastCheck: null,
    usage: { inputTokens: 0, outputTokens: 0 },
    costUsd: 0,
    model: '',
    iteration: 0,
    maxIterations: 0,
    fileVersion: 0,
    lastSeq: -1,
  };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Applies one protocol event. Pure: returns a new state, never mutates the old one. */
export function reduce(state: UiState, e: AgentEvent, price?: Price): UiState {
  const s: UiState = { ...state, lastSeq: e.seq };
  const log = (entry: Omit<LogEntry, 'seq' | 'at' | 'runId'>) => {
    s.log = [...s.log, { seq: e.seq, at: e.at, runId: e.runId, ...entry }];
  };
  switch (e.type) {
    case 'run_start':
      s.status = 'running';
      s.runs = [...s.runs, { runId: e.runId, prompt: e.prompt, resumed: e.resumed }];
      s.model = e.model;
      s.iteration = 0;
      s.maxIterations = e.maxIterations;
      log({ kind: 'run', title: e.resumed ? 'Resumed with a new instruction' : 'New run', detail: e.prompt });
      break;
    case 'iteration':
      s.iteration = e.n;
      log({ kind: 'iteration', title: `Iteration ${e.n} of ${s.maxIterations || '?'}` });
      break;
    case 'plan':
      s.plan = e.steps;
      break;
    case 'note':
      log({ kind: 'note', title: 'Agent', detail: e.text });
      break;
    case 'file_diff': {
      const prev = s.files[e.path];
      s.files = {
        ...s.files,
        [e.path]: {
          path: e.path,
          content: e.content,
          before: e.change === 'create' ? null : (prev?.content ?? null),
          added: e.added,
          removed: e.removed,
          changes: (prev?.changes ?? 0) + 1,
          lastPatch: e.patch,
          lastSeq: e.seq,
        },
      };
      s.fileVersion = state.fileVersion + 1;
      const verb = e.change === 'create' ? 'Created' : e.change === 'delete' ? 'Deleted' : 'Edited';
      log({
        kind: 'file',
        title: `${verb} ${e.path}`,
        detail: `+${e.added} −${e.removed}`,
        path: e.path,
        patch: e.patch,
      });
      break;
    }
    case 'file_read':
      log({ kind: 'read', title: `Read ${e.path}`, ok: e.found, path: e.path });
      break;
    case 'check_result': {
      s.lastCheck = { ok: e.ok, summary: e.summary, problems: e.problems };
      const errors = e.problems.filter((p) => p.severity === 'error').length;
      const warnings = e.problems.length - errors;
      const title = e.ok
        ? `Checks passed${warnings ? ` with ${plural(warnings, 'warning')}` : ''}`
        : `Checks failed: ${plural(errors, 'error')}`;
      log({ kind: 'check', title, ok: e.ok, detail: e.summary });
      break;
    }
    case 'usage':
      s.usage = {
        inputTokens: state.usage.inputTokens + e.usage.inputTokens,
        outputTokens: state.usage.outputTokens + e.usage.outputTokens,
      };
      s.costUsd = state.costUsd + costUsd(e.usage, price);
      s.model = e.model;
      break;
    case 'done':
      s.status = e.reason === 'finished' ? 'finished' : e.reason === 'cancelled' ? 'stopped' : 'capped';
      log({
        kind: 'done',
        title:
          e.reason === 'finished'
            ? 'Finished'
            : e.reason === 'cancelled'
              ? 'Stopped'
              : 'Iteration cap reached',
        detail: e.summary,
        ok: e.reason === 'finished',
      });
      break;
    case 'error':
      s.status = 'error';
      log({ kind: 'error', title: 'Error', detail: e.message, ok: false });
      break;
  }
  return s;
}

export function reduceAll(events: AgentEvent[], price?: Price): UiState {
  return events.reduce((st, e) => reduce(st, e, price), initialState());
}

/** Current file tree (deleted files left out), ready for the preview builder. */
export function snapshot(state: UiState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of Object.values(state.files)) if (f.content !== null) out[f.path] = f.content;
  return out;
}

/** Files sorted folders-first then by name, each with its depth for indentation. */
export function fileTree(state: UiState): { path: string; name: string; depth: number; file: FileState }[] {
  return Object.values(state.files)
    .sort((a, b) => {
      const da = a.path.includes('/');
      const db = b.path.includes('/');
      if (da !== db) return da ? -1 : 1;
      return a.path.localeCompare(b.path);
    })
    .map((file) => {
      const parts = file.path.split('/');
      return { path: file.path, name: parts[parts.length - 1] ?? file.path, depth: parts.length - 1, file };
    });
}
