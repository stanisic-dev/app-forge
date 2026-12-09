import type { AgentEvent, Recording } from '@app-forge/agent';
import {
  ScriptExhaustedError,
  sleep,
  throwIfAborted,
  type ChatRequest,
  type ChatResult,
  type Provider,
} from '@app-forge/llm';

/**
 * Rebuilds model replies from a recording so the in-browser Demo mode can drive the real
 * agent loop (real Stop, real interrupt) without any key. Each recorded iteration becomes
 * one scripted reply with the same plan, writes, checks and finish.
 */
export function turnsFromRecording(rec: Recording): string[] {
  const turns: string[] = [];
  let parts: string[] | null = null;
  let planSent = new Set<string>();
  const flush = () => {
    if (parts && parts.length) turns.push(parts.join('\n'));
    parts = null;
  };
  for (const e of rec.events as AgentEvent[]) {
    switch (e.type) {
      case 'run_start':
        flush();
        planSent = new Set();
        break;
      case 'iteration':
        flush();
        parts = [];
        break;
      case 'note':
        parts?.push(e.text);
        break;
      case 'plan': {
        const key = e.steps.map((s) => s.title).join('\n');
        if (
          !planSent.has(key) &&
          e.steps.every((s, i) => (i === 0 ? s.status === 'active' : s.status === 'pending'))
        ) {
          planSent.add(key);
          parts?.push(`<plan>\n${e.steps.map((s, i) => `${i + 1}. ${s.title}`).join('\n')}\n</plan>`);
        }
        break;
      }
      case 'file_diff':
        parts?.push(
          e.content === null
            ? `<delete path="${e.path}"/>`
            : `<write path="${e.path}">\n${e.content}</write>`,
        );
        break;
      case 'file_read':
        parts?.push(`<read path="${e.path}"/>`);
        break;
      case 'check_result':
        parts?.push('<check/>');
        break;
      case 'done':
        if (e.reason === 'finished') parts?.push(`<finish>${e.summary}</finish>`);
        flush();
        break;
    }
  }
  flush();
  // Several automatic checks may collapse into one; keep each reply's tags unique where it matters.
  return turns.map((t) => t.replace(/(<check\/>\n?){2,}/g, '<check/>\n'));
}

const STOP_MARK = '[stopped by the user;';

/**
 * The Demo provider. It serves the scripted replies in order, with one rule that a real model
 * follows on its own: if the previous reply was cut off by Stop (some of its actions were not
 * applied), the first reply after the user's next instruction repeats that reply in full.
 * Writes are whole-file and idempotent, so repeating is safe.
 */
export function createDemoProvider(
  turns: string[],
  opts: { delayMs?: number; model?: string } = {},
): Provider {
  let next = 0;
  let lastServed = -1;
  const model = opts.model ?? 'mock (scripted)';
  return {
    id: 'demo',
    model,
    async chat(req: ChatRequest): Promise<ChatResult> {
      throwIfAborted(req.signal);
      if (opts.delayMs) await sleep(opts.delayMs, req.signal);
      const msgs = req.messages;
      const lastAssistant = msgs.map((m) => m.role).lastIndexOf('assistant');
      const cut = msgs
        .slice(lastAssistant + 1)
        .some((m) => m.role === 'user' && m.content.startsWith(STOP_MARK));
      if (!(cut && lastServed >= 0) && next >= turns.length) {
        throw new ScriptExhaustedError('the demo script has no more replies');
      }
      const index = cut && lastServed >= 0 ? lastServed : next++;
      lastServed = index;
      const text = turns[index] ?? '';
      const input = msgs.reduce((n, m) => n + m.content.length, 0);
      return {
        text,
        model,
        usage: { inputTokens: Math.ceil(input / 4), outputTokens: Math.ceil(text.length / 4) },
        stopReason: 'end',
      };
    },
  };
}
