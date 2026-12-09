import { describe, expect, it } from 'vitest';
import { MockProvider, ScriptExhaustedError, addUsage, costUsd, isAbortError, sleep } from '../src/index.js';

const req = { messages: [{ role: 'user' as const, content: 'hi there' }] };

describe('MockProvider', () => {
  it('answers in script order and records the calls', async () => {
    const p = new MockProvider({ turns: ['one', (_r, i) => `turn ${i}`] });
    expect((await p.chat(req)).text).toBe('one');
    expect((await p.chat(req)).text).toBe('turn 1');
    expect(p.calls).toHaveLength(2);
    expect(p.remaining).toBe(0);
    await expect(p.chat(req)).rejects.toBeInstanceOf(ScriptExhaustedError);
  });

  it('derives usage from text length unless it is fixed', async () => {
    const derived = await new MockProvider({ turns: ['12345678'] }).chat(req);
    expect(derived.usage).toEqual({ inputTokens: 2, outputTokens: 2 });
    const fixed = await new MockProvider({ turns: ['x'], usage: { inputTokens: 9, outputTokens: 9 } }).chat(
      req,
    );
    expect(fixed.usage).toEqual({ inputTokens: 9, outputTokens: 9 });
  });

  it('is cancellable during its simulated latency and does not consume the turn', async () => {
    const p = new MockProvider({ turns: ['late'], delayMs: 1000 });
    const ac = new AbortController();
    const pending = p.chat({ ...req, signal: ac.signal });
    setTimeout(() => ac.abort(), 5);
    const err = await pending.catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    expect(p.remaining).toBe(1);
  });

  it('rejects at once when the signal is already aborted', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(
      new MockProvider({ turns: ['x'] }).chat({ ...req, signal: ac.signal }),
    ).rejects.toMatchObject({
      name: 'AbortError',
    });
    await expect(sleep(10, ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('pricing', () => {
  it('computes cost per million tokens and adds usage', () => {
    expect(costUsd({ inputTokens: 1_000_000, outputTokens: 500_000 }, { input: 3, output: 15 })).toBeCloseTo(
      10.5,
    );
    expect(costUsd({ inputTokens: 10, outputTokens: 10 }, undefined)).toBe(0);
    expect(addUsage({ inputTokens: 1, outputTokens: 2 }, { inputTokens: 3, outputTokens: 4 })).toEqual({
      inputTokens: 4,
      outputTokens: 6,
    });
  });
});
