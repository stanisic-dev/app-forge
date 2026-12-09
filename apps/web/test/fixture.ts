import { MockProvider } from '@app-forge/llm';
import { Session, type AgentEvent, type Recording } from '@app-forge/agent';

export const page = `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><p id="x">hi</p><script src="app.js"></script></body></html>`;

/** Produces a real event stream (with one interrupt) through the real Session. */
export async function makeRecording(): Promise<Recording> {
  const provider = new MockProvider({
    delayMs: 15,
    turns: [
      `Laying it out.\n<plan>\n1. Markup\n2. Logic\n</plan>\n<write path="index.html">${page}</write>\n<write path="style.css">p{color:red}</write>\n<write path="app.js">let n = 1;</write>\n<check/>`,
      '<write path="app.js">let n = 2;</write><delete path="style.css"/><write path="style.css">p{color:blue}</write><check/><finish>Done.</finish>',
    ],
  });
  const session = new Session({ provider });
  await session.send('A page');
  const events: AgentEvent[] = session.events;
  return {
    format: 'app-forge.recording',
    version: 1,
    title: 't',
    model: 'mock-1',
    recordedAt: '2026-01-01T00:00:00Z',
    prompts: ['A page'],
    events,
  };
}
