import { describe, expect, it } from 'vitest';
import { MockProvider } from '@app-forge/llm';
import { Session, type AgentEvent } from '@app-forge/agent';
import { MAX_GAP_MS, ReplayPlayer, delayFor, parseRecording, type Scheduler } from '../src/lib/replay.js';
import { turnsFromRecording } from '../src/lib/mock-script.js';
import { reduceAll, snapshot } from '../src/lib/store.js';
import { makeRecording } from './fixture.js';

function manualScheduler() {
  const queue: { fn: () => void; ms: number }[] = [];
  const sched: Scheduler = {
    set: (fn, ms) => {
      const job = { fn, ms };
      queue.push(job);
      return job;
    },
    clear: (h) => {
      const i = queue.indexOf(h as (typeof queue)[number]);
      if (i >= 0) queue.splice(i, 1);
    },
  };
  return { sched, queue, tick: () => queue.shift()?.fn() };
}

describe('delayFor', () => {
  const ev = (type: AgentEvent['type'], at: number) => ({ v: 1, runId: 'r', seq: 0, at, type }) as AgentEvent;
  it('compresses long model waits and keeps a floor for diffs', () => {
    expect(delayFor(ev('iteration', 0), ev('usage', 30_000), 1)).toBe(MAX_GAP_MS);
    expect(delayFor(ev('usage', 0), ev('file_diff', 5), 1)).toBe(420);
    expect(delayFor(ev('usage', 0), ev('file_diff', 5), 2)).toBe(210);
    expect(delayFor(undefined, ev('run_start', 0), 1)).toBe(60);
    expect(delayFor(ev('usage', 0), ev('done', 100), 100)).toBe(1);
  });
});

describe('parseRecording', () => {
  it('accepts a valid recording and rejects others', async () => {
    const rec = await makeRecording();
    expect(parseRecording(JSON.parse(JSON.stringify(rec))).events).toHaveLength(rec.events.length);
    expect(() => parseRecording({ format: 'x' })).toThrow(/not an app-forge recording/);
    expect(() => parseRecording({ ...rec, events: [{ ...rec.events[0], v: 9 }] })).toThrow(/invalid events/);
  });
});

describe('ReplayPlayer', () => {
  it('plays in order, pauses, steps and seeks backwards with a reset', async () => {
    const rec = await makeRecording();
    const seen: string[] = [];
    let resets = 0;
    const states: number[] = [];
    const m = manualScheduler();
    const p = new ReplayPlayer(
      rec.events,
      {
        onEvent: (e) => seen.push(e.type),
        onReset: () => {
          resets++;
          seen.length = 0;
        },
        onState: (s) => states.push(s.index),
      },
      m.sched,
    );
    p.play();
    expect(p.playing).toBe(true);
    m.tick();
    m.tick();
    expect(seen).toEqual(['run_start', 'iteration']);
    p.pause();
    expect(m.queue).toHaveLength(0);
    p.step();
    expect(seen).toHaveLength(3);
    p.seek(1);
    expect(resets).toBe(1);
    expect(seen).toEqual(['run_start']);
    p.seek(rec.events.length);
    expect(p.finished).toBe(true);
    expect(seen.at(-1)).toBe('done');
    p.play(); // restarts from the beginning
    expect(resets).toBe(2);
    while (m.queue.length) m.tick();
    expect(p.playing).toBe(false);
    expect(seen).toHaveLength(rec.events.length);
    expect(states.length).toBeGreaterThan(5);
    p.play();
    p.play(); // idempotent
    p.speed = 4;
    p.seek(3); // keeps playing after a seek
    expect(p.playing).toBe(true);
    p.pause();
  });
});

describe('turnsFromRecording', () => {
  it('rebuilds replies that drive the real loop to the same files', async () => {
    const rec = await makeRecording();
    const turns = turnsFromRecording(rec);
    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatch(/^Laying it out\.\n<plan>\n1\. Markup\n2\. Logic\n<\/plan>/);
    const session = new Session({ provider: new MockProvider({ turns }) });
    expect((await session.send('again')).reason).toBe('finished');
    expect(session.fs.snapshot()).toEqual(snapshot(reduceAll(rec.events)));
  });
});

describe('createDemoProvider', () => {
  it('repeats a reply that Stop cut short, then continues the script', async () => {
    const { createDemoProvider } = await import('../src/lib/mock-script.js');
    const rec = await makeRecording();
    const turns = turnsFromRecording(rec);
    const session = new Session({ provider: createDemoProvider(turns), actionDelayMs: 20 });
    let stopped = false;
    session.subscribe((e) => {
      if (!stopped && e.type === 'file_diff' && e.path === 'index.html') {
        stopped = true;
        void session.stop();
      }
    });
    expect((await session.send('A page')).reason).toBe('cancelled');
    expect(session.fs.list()).toEqual(['index.html']);
    expect((await session.send('continue')).reason).toBe('finished');
    expect(session.fs.snapshot()).toEqual(snapshot(reduceAll(rec.events)));
  });

  it('reports an exhausted script as an error', async () => {
    const { createDemoProvider } = await import('../src/lib/mock-script.js');
    const p = createDemoProvider(['<finish>x</finish>']);
    await p.chat({ messages: [{ role: 'user', content: 'a' }] });
    await expect(p.chat({ messages: [{ role: 'user', content: 'b' }] })).rejects.toThrow(/no more replies/);
  });
});
