import { describe, expect, it } from 'vitest';
import { MockProvider, ProviderError, type ChatRequest } from '@app-forge/llm';
import { VirtualFS } from '@app-forge/sandbox';
import { runAgent, validateEvents, type AgentEvent } from '../src/index.js';
import { css, html, js, writeAll } from './helpers.js';

function collect() {
  const events: AgentEvent[] = [];
  return { events, onEvent: (e: AgentEvent) => events.push(e), types: () => events.map((e) => e.type) };
}

describe('runAgent', () => {
  it('plans, writes, checks and finishes', async () => {
    const fs = new VirtualFS();
    const c = collect();
    const provider = new MockProvider({
      turns: [writeAll('<check/>'), '<step n="2"/><finish>A click counter.</finish>'],
    });
    const res = await runAgent({ provider, fs, instruction: 'A click counter', onEvent: c.onEvent });
    expect(res.reason).toBe('finished');
    expect(res.iterations).toBe(2);
    expect(fs.list()).toEqual(['app.js', 'index.html', 'style.css']);
    expect(c.types()).toEqual([
      'run_start',
      'iteration',
      'usage',
      'plan',
      'file_diff',
      'file_diff',
      'file_diff',
      'check_result',
      'iteration',
      'usage',
      'plan',
      'plan',
      'done',
    ]);
    expect(validateEvents(c.events)).toEqual([]);
    const diff = c.events.find((e) => e.type === 'file_diff');
    expect(diff).toMatchObject({ path: 'index.html', change: 'create', added: 3, removed: 0 });
    const last = c.events.at(-1);
    expect(last).toMatchObject({ type: 'done', reason: 'finished', summary: 'A click counter.' });
    const finalPlan = c.events.filter((e) => e.type === 'plan').at(-1);
    expect(finalPlan && finalPlan.type === 'plan' && finalPlan.steps.every((s) => s.status === 'done')).toBe(
      true,
    );
  });

  it('recovers after a failing check by feeding the problems back', async () => {
    const fs = new VirtualFS();
    const c = collect();
    const broken = writeAll('<check/>').replace(js, 'const b = ;');
    const provider = new MockProvider({
      turns: [
        broken,
        (req: ChatRequest) => {
          const last = req.messages.at(-1)?.content ?? '';
          expect(last).toMatch(/ERROR app\.js:1 \[syntax\]/);
          return `<write path="app.js">${js}</write><check/>`;
        },
        '<finish>Fixed.</finish>',
      ],
    });
    const res = await runAgent({ provider, fs, instruction: 'counter', onEvent: c.onEvent });
    expect(res.reason).toBe('finished');
    const checks = c.events
      .filter((e) => e.type === 'check_result')
      .map((e) => e.type === 'check_result' && e.ok);
    expect(checks).toEqual([false, true]);
    const modify = c.events.filter((e) => e.type === 'file_diff').at(-1);
    expect(modify).toMatchObject({ path: 'app.js', change: 'modify', added: 2, removed: 1 });
  });

  it('rejects finish while checks fail and runs a check itself when none followed the writes', async () => {
    const fs = new VirtualFS();
    const c = collect();
    const provider = new MockProvider({
      turns: [
        '<write path="index.html"><html><body><script src="missing.js"></script></body></html></write><finish>Done</finish>',
        (req: ChatRequest) => {
          expect(req.messages.at(-1)?.content).toMatch(/finish rejected[\s\S]*missing\.js does not exist/);
          return '<write path="missing.js">let ok = true;</write><finish>Done now</finish>';
        },
      ],
    });
    const res = await runAgent({ provider, fs, instruction: 'x', onEvent: c.onEvent });
    expect(res.reason).toBe('finished');
    expect(c.types().filter((t) => t === 'check_result')).toHaveLength(2);
  });

  it('stops at the iteration cap', async () => {
    const c = collect();
    const provider = new MockProvider({ turns: Array.from({ length: 10 }, () => '<list/>') });
    const res = await runAgent({
      provider,
      fs: new VirtualFS(),
      instruction: 'x',
      maxIterations: 3,
      onEvent: c.onEvent,
    });
    expect(res).toMatchObject({ reason: 'max_iterations', iterations: 3 });
    expect(provider.calls).toHaveLength(3);
    expect(c.events.at(-1)).toMatchObject({ type: 'done', reason: 'max_iterations' });
  });

  it('cancels mid-edit: the files written so far stay whole, the rest are not applied', async () => {
    const fs = new VirtualFS();
    const ac = new AbortController();
    const history: { role: 'system' | 'user' | 'assistant'; content: string }[] = [];
    const c = collect();
    const provider = new MockProvider({ turns: [writeAll('<check/>')] });
    const res = await runAgent({
      provider,
      fs,
      history,
      instruction: 'counter',
      signal: ac.signal,
      onEvent: (e) => {
        c.onEvent(e);
        if (e.type === 'file_diff') ac.abort();
      },
    });
    expect(res.reason).toBe('cancelled');
    expect(fs.list()).toEqual(['index.html']);
    expect(fs.read('index.html')).toBe(`${html}\n`);
    expect(c.types().filter((t) => t === 'file_diff')).toHaveLength(1);
    expect(c.types()).not.toContain('check_result');
    expect(c.events.at(-1)).toMatchObject({ type: 'done', reason: 'cancelled' });
    expect(history.at(-1)?.content).toBe('[stopped by the user; 3 remaining action(s) were not applied]');
  });

  it('cancels during the pause between actions (demo pacing)', async () => {
    const fs = new VirtualFS();
    const ac = new AbortController();
    const provider = new MockProvider({ turns: [writeAll('<check/>')] });
    const pending = runAgent({
      provider,
      fs,
      instruction: 'x',
      signal: ac.signal,
      actionDelayMs: 40,
      onEvent: (e) => {
        if (e.type === 'file_diff' && e.path === 'style.css') setTimeout(() => ac.abort(), 5);
      },
    });
    expect((await pending).reason).toBe('cancelled');
    expect(fs.list()).toEqual(['index.html', 'style.css']);
  });

  it('cancels a model call in flight without consuming the scripted turn', async () => {
    const ac = new AbortController();
    const provider = new MockProvider({ turns: ['<finish>x</finish>'], delayMs: 500 });
    const pending = runAgent({ provider, fs: new VirtualFS(), instruction: 'x', signal: ac.signal });
    setTimeout(() => ac.abort(), 10);
    expect((await pending).reason).toBe('cancelled');
    expect(provider.remaining).toBe(1);
  });

  it('cancels before starting when the signal is already aborted', async () => {
    const ac = new AbortController();
    ac.abort();
    const res = await runAgent({
      provider: new MockProvider({ turns: [] }),
      fs: new VirtualFS(),
      instruction: 'x',
      signal: ac.signal,
    });
    expect(res).toMatchObject({ reason: 'cancelled', iterations: 0 });
  });

  it('retries retryable provider errors, then reports a terminal error', async () => {
    let calls = 0;
    const flaky = {
      id: 'flaky',
      model: 'f',
      chat: async () => {
        calls++;
        if (calls < 3) throw new ProviderError('rate limited', 429, true);
        return {
          text: '<write path="index.html"><html><body>ok</body></html></write><finish>ok</finish>',
          model: 'f',
          usage: { inputTokens: 1, outputTokens: 1 },
          stopReason: 'end' as const,
        };
      },
    };
    expect(
      (await runAgent({ provider: flaky, fs: new VirtualFS(), instruction: 'x', retryDelayMs: 1 })).reason,
    ).toBe('finished');
    expect(calls).toBe(3);

    const c = collect();
    const dead = {
      id: 'dead',
      model: 'd',
      chat: async () => Promise.reject(new ProviderError('key rejected', 401, false)),
    };
    const res = await runAgent({ provider: dead, fs: new VirtualFS(), instruction: 'x', onEvent: c.onEvent });
    expect(res.reason).toBe('error');
    expect(c.events.at(-1)).toMatchObject({ type: 'error', message: 'key rejected', retryable: false });
  });

  it('nudges the model when a reply has no tags and reports bad actions', async () => {
    const provider = new MockProvider({
      turns: [
        'I think we should build it.',
        (req: ChatRequest) => {
          expect(req.messages.at(-1)?.content).toMatch(/no action tags/);
          return '<write path="../escape.js">x</write><read path="nope.js"/><read path="/abs"/><delete path="nope.js"/><write path="index.html"><html><body>x</body></html></write><write path="index.html"><html><body>x</body></html></write><list/>';
        },
        (req: ChatRequest) => {
          const out = req.messages.at(-1)?.content ?? '';
          expect(out).toContain('write ../escape.js: ERROR');
          expect(out).toContain('read nope.js: no such file');
          expect(out).toContain('read /abs: ERROR');
          expect(out).toContain('delete nope.js: no such file');
          expect(out).toContain('write index.html: unchanged');
          expect(out).toContain('files:\nindex.html');
          return '<read path="index.html"/><delete path="index.html"/><write path="index.html"><html><body>y</body></html></write><finish></finish>';
        },
      ],
    });
    const c = collect();
    const res = await runAgent({ provider, fs: new VirtualFS(), instruction: 'x', onEvent: c.onEvent });
    expect(res.reason).toBe('finished');
    expect(c.events.find((e) => e.type === 'note')).toMatchObject({ text: 'I think we should build it.' });
    expect(
      c.events.filter((e) => e.type === 'file_diff').map((e) => e.type === 'file_diff' && e.change),
    ).toEqual(['create', 'delete', 'create']);
    expect(c.events.at(-1)).toMatchObject({ type: 'done', summary: 'Done.' });
  });
});

describe('validateEvents', () => {
  it('flags bad versions, types, order and run ids', () => {
    const ok = { v: 1, runId: 'r', seq: 0, at: 0, type: 'iteration', n: 1 };
    expect(validateEvents([ok])).toEqual([]);
    const errors = validateEvents([ok, { ...ok, v: 2, seq: 0, at: -1, runId: '', type: 'boom' }, null]);
    expect(errors).toEqual([
      '#1: unsupported version 2',
      '#1: unknown type boom',
      '#1: seq must increase',
      '#1: at must not decrease',
      '#1: missing runId',
      '#2: not an object',
    ]);
  });
});

export { css };
