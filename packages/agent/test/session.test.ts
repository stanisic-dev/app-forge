import { describe, expect, it } from 'vitest';
import { MockProvider, type ChatRequest } from '@app-forge/llm';
import { Session, validateEvents } from '../src/index.js';
import { writeAll } from './helpers.js';

describe('Session', () => {
  it('stops a run when a new instruction arrives and resumes with history and current files', async () => {
    const provider = new MockProvider({
      delayMs: 30,
      turns: [
        writeAll('<check/>'),
        // The first run is stopped while waiting for its second reply, so that call never
        // consumes a turn: the next scripted reply answers the resumed run.
        (req: ChatRequest) => {
          const last = req.messages.at(-1)?.content ?? '';
          expect(last).toMatch(/^New instruction from the user/);
          expect(last).toContain('Make the button green');
          expect(last).toMatch(/- app\.js\n- index\.html\n- style\.css/);
          return '<write path="style.css">button { background: green; }</write><check/><finish>Green now.</finish>';
        },
      ],
    });
    const session = new Session({ provider, maxIterations: 6 });
    const seen: string[] = [];
    session.subscribe((e) => seen.push(`${e.runId}:${e.type}`));
    const first = session.send('A click counter');
    // Interrupt once the first run is waiting on its second model call.
    await new Promise<void>((resolve) => {
      const off = session.subscribe((e) => {
        if (e.type === 'iteration' && e.n === 2) {
          off();
          resolve();
        }
      });
    });
    expect(session.running).toBe(true);
    const second = session.send('Make the button green');
    expect((await first).reason).toBe('cancelled');
    expect((await second).reason).toBe('finished');
    expect(session.running).toBe(false);
    expect(session.fs.read('style.css')).toBe('button { background: green; }\n');
    expect(seen).toContain('run-1:done');
    expect(seen.at(-1)).toBe('run-2:done');
    expect(validateEvents(session.events)).toEqual([]);
    expect(provider.remaining).toBe(0);
  });

  it('stop() is safe when idle', async () => {
    const session = new Session({ provider: new MockProvider({ turns: [] }) });
    await expect(session.stop()).resolves.toBeUndefined();
  });
});
