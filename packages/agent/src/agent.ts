import {
  addUsage,
  isAbortError,
  sleep,
  throwIfAborted,
  type ChatMessage,
  type Provider,
  type Usage,
} from '@app-forge/llm';
import {
  diffLines,
  diffStats,
  formatProblems,
  runChecks,
  unifiedPatch,
  type CheckResult,
  type VirtualFS,
} from '@app-forge/sandbox';
import { PROTOCOL_VERSION, type AgentEvent, type AgentEventBody, type PlanStep } from './events.js';
import { parseActions, type Action } from './protocol.js';
import { SYSTEM_PROMPT, userTurn } from './prompt.js';

export interface RunOptions {
  provider: Provider;
  fs: VirtualFS;
  instruction: string;
  /** Earlier turns of the same session (without the system prompt). Appended to in place. */
  history?: ChatMessage[];
  maxIterations?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Replaces the static checker, e.g. with an esbuild bundle check in Node mode. */
  check?: (fs: VirtualFS) => CheckResult | Promise<CheckResult>;
  /** Event sink. Called synchronously in order. */
  onEvent?: (event: AgentEvent) => void;
  runId?: string;
  /** Session clock and sequence, shared across runs of one session. */
  clock?: () => number;
  seq?: { next: number };
  retries?: number;
  retryDelayMs?: number;
  /** Pause between applied actions. 0 in production; the demo uses it so each edit is visible. */
  actionDelayMs?: number;
}

export interface RunResult {
  reason: 'finished' | 'cancelled' | 'max_iterations' | 'error';
  iterations: number;
  usage: Usage;
}

let runCounter = 0;

/**
 * One agent run: plan → edit → check → fix until the model finishes with passing checks,
 * the iteration cap is hit, or the signal aborts. Every observable step becomes an event.
 *
 * Cancellation is checked before every model call and before every action, and the model
 * call itself is aborted. A write is applied whole or not at all, so a stopped run leaves
 * the file tree in a consistent state that the next run can continue from.
 */
export async function runAgent(opts: RunOptions): Promise<RunResult> {
  const {
    provider,
    fs,
    instruction,
    signal,
    maxIterations = 8,
    maxTokens = 8000,
    retries = 2,
    retryDelayMs = 800,
    actionDelayMs = 0,
  } = opts;
  const history = opts.history ?? [];
  const runId = opts.runId ?? `run-${++runCounter}`;
  const start = Date.now();
  const clock = opts.clock ?? (() => Date.now() - start);
  const seq = opts.seq ?? { next: 0 };
  const check = opts.check ?? ((f: VirtualFS) => runChecks(f));
  const resumed = history.length > 0;
  let total: Usage = { inputTokens: 0, outputTokens: 0 };
  let plan: PlanStep[] = [];
  let iterations = 0;
  // Is the last check result still valid for the current files? Survives across iterations.
  let lastCheck: CheckResult | null = null;
  let checkedAfterWrite = false;

  const emit = (body: AgentEventBody): void => {
    const event = {
      v: PROTOCOL_VERSION,
      runId,
      seq: seq.next++,
      at: Math.round(clock()),
      ...body,
    } as AgentEvent;
    opts.onEvent?.(event);
  };

  emit({ type: 'run_start', prompt: instruction, resumed, maxIterations, model: provider.model });
  history.push({ role: 'user', content: userTurn(instruction, fs.list(), resumed) });

  const setStep = (n: number, status: PlanStep['status']): void => {
    const step = plan.find((s) => s.id === n);
    if (!step) return;
    if (status === 'active') for (const s of plan) if (s.status === 'active' && s.id !== n) s.status = 'done';
    step.status = status;
    emit({ type: 'plan', steps: plan.map((s) => ({ ...s })) });
  };

  const runCheck = async (): Promise<CheckResult> => {
    const result = await check(fs);
    emit({ type: 'check_result', ok: result.ok, problems: result.problems, summary: formatProblems(result) });
    return result;
  };

  try {
    while (iterations < maxIterations) {
      throwIfAborted(signal);
      iterations++;
      emit({ type: 'iteration', n: iterations });
      const res = await callWithRetry(provider, [{ role: 'system', content: SYSTEM_PROMPT }, ...history], {
        maxTokens,
        signal,
        retries,
        retryDelayMs,
      });
      total = addUsage(total, res.usage);
      emit({ type: 'usage', usage: res.usage, total, model: res.model });
      history.push({ role: 'assistant', content: res.text });

      const { actions, note } = parseActions(res.text);
      if (note) emit({ type: 'note', text: note.slice(0, 600) });
      const results: string[] = [];
      let finished: string | null = null;

      for (let i = 0; i < actions.length; i++) {
        if (signal?.aborted) {
          const skipped = actions.length - i;
          history.push({
            role: 'user',
            content: `[stopped by the user; ${skipped} remaining action(s) were not applied]`,
          });
          throwIfAborted(signal);
        }
        if (actionDelayMs > 0 && i > 0) {
          try {
            await sleep(actionDelayMs, signal);
          } catch {
            // Aborted during the pause: record it like any other stop between actions.
            history.push({
              role: 'user',
              content: `[stopped by the user; ${actions.length - i} remaining action(s) were not applied]`,
            });
            throwIfAborted(signal);
          }
        }
        const action = actions[i] as Action;
        switch (action.kind) {
          case 'plan':
            plan = action.steps
              .slice(0, 10)
              .map((title, idx) => ({ id: idx + 1, title, status: idx === 0 ? 'active' : 'pending' }));
            emit({ type: 'plan', steps: plan.map((s) => ({ ...s })) });
            results.push(`plan: ${plan.length} steps recorded`);
            break;
          case 'step':
            setStep(action.n, action.status);
            break;
          case 'write':
          case 'delete': {
            try {
              const change =
                action.kind === 'write' ? fs.write(action.path, action.content) : fs.delete(action.path);
              if (!change) {
                results.push(`delete ${action.path}: no such file`);
                break;
              }
              if (change.before === change.after) {
                results.push(`write ${change.path}: unchanged`);
                break;
              }
              const stats = diffStats(diffLines(change.before ?? '', change.after ?? ''));
              emit({
                type: 'file_diff',
                path: change.path,
                change: change.before === null ? 'create' : change.after === null ? 'delete' : 'modify',
                patch: unifiedPatch(change.path, change.before, change.after),
                ...stats,
                content: change.after,
              });
              checkedAfterWrite = false;
              results.push(`${action.kind} ${change.path}: ok (+${stats.added} -${stats.removed})`);
            } catch (err) {
              results.push(`${action.kind} ${action.path}: ERROR ${(err as Error).message}`);
            }
            break;
          }
          case 'read': {
            let content: string | undefined;
            try {
              content = fs.read(action.path);
            } catch (err) {
              results.push(`read ${action.path}: ERROR ${(err as Error).message}`);
              break;
            }
            emit({ type: 'file_read', path: action.path, found: content !== undefined });
            results.push(
              content === undefined
                ? `read ${action.path}: no such file`
                : `read ${action.path}:\n${content}`,
            );
            break;
          }
          case 'list':
            results.push(`files:\n${fs.list().join('\n') || '(empty)'}`);
            break;
          case 'check':
            lastCheck = await runCheck();
            checkedAfterWrite = true;
            results.push(`check:\n${formatProblems(lastCheck)}`);
            break;
          case 'finish':
            finished = action.summary || 'Done.';
            break;
          case 'invalid':
            results.push(`ERROR ${action.reason}`);
            break;
        }
      }

      if (finished !== null) {
        throwIfAborted(signal);
        if (!checkedAfterWrite || !lastCheck) lastCheck = await runCheck();
        if (lastCheck.ok) {
          for (const s of plan) s.status = 'done';
          if (plan.length) emit({ type: 'plan', steps: plan.map((s) => ({ ...s })) });
          emit({ type: 'done', reason: 'finished', summary: finished, iterations });
          return { reason: 'finished', iterations, usage: total };
        }
        results.push(`finish rejected, checks are failing:\n${formatProblems(lastCheck)}`);
      } else if (actions.length === 0) {
        results.push('ERROR your reply had no action tags. Use <write>, <check/> and <finish> as described.');
      }
      history.push({ role: 'user', content: results.join('\n\n') });
    }
    emit({
      type: 'done',
      reason: 'max_iterations',
      summary: `Stopped after ${maxIterations} iterations.`,
      iterations,
    });
    return { reason: 'max_iterations', iterations, usage: total };
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) {
      emit({ type: 'done', reason: 'cancelled', summary: 'Stopped by the user.', iterations });
      return { reason: 'cancelled', iterations, usage: total };
    }
    const e = err as { message?: string; retryable?: boolean };
    emit({ type: 'error', message: e.message ?? String(err), retryable: Boolean(e.retryable) });
    return { reason: 'error', iterations, usage: total };
  }
}

async function callWithRetry(
  provider: Provider,
  messages: ChatMessage[],
  o: { maxTokens: number; signal: AbortSignal | undefined; retries: number; retryDelayMs: number },
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await provider.chat({
        messages,
        maxTokens: o.maxTokens,
        ...(o.signal ? { signal: o.signal } : {}),
      });
    } catch (err) {
      const retryable = (err as { retryable?: boolean }).retryable === true;
      if (!retryable || attempt >= o.retries || isAbortError(err)) throw err;
      await sleep(o.retryDelayMs * 2 ** attempt, o.signal);
    }
  }
}
