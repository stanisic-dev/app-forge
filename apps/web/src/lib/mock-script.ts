import type { AgentEvent, Recording } from '@app-forge/agent';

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
