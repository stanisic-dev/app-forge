import { describe, expect, it } from 'vitest';
import { inspect } from 'node:util';
import {
  AnthropicProvider,
  MemoryKey,
  OpenAIProvider,
  ProviderError,
  redact,
  type FetchLike,
} from '../src/index.js';

interface Captured {
  url: string;
  init: RequestInit;
}

function fakeFetch(status: number, body: unknown, seen: Captured[] = []): FetchLike {
  return async (url, init) => {
    seen.push({ url, init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
}

const messages = [
  { role: 'system' as const, content: 'You build apps.' },
  { role: 'user' as const, content: 'A counter.' },
];

describe('AnthropicProvider', () => {
  it('sends the Messages API shape with the key in a header only', async () => {
    const seen: Captured[] = [];
    const p = new AnthropicProvider({
      key: new MemoryKey('sk-ant-test-1234567890'),
      model: 'claude-x',
      browser: true,
      fetch: fakeFetch(
        200,
        {
          content: [{ type: 'text', text: 'hello' }],
          usage: { input_tokens: 12, output_tokens: 3 },
          stop_reason: 'end_turn',
        },
        seen,
      ),
    });
    const res = await p.chat({ messages, maxTokens: 100 });
    expect(res).toEqual({
      text: 'hello',
      model: 'claude-x',
      usage: { inputTokens: 12, outputTokens: 3 },
      stopReason: 'end',
    });
    expect(seen[0]?.url).toBe('https://api.anthropic.com/v1/messages');
    const headers = seen[0]?.init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant-test-1234567890');
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    const body = JSON.parse(String(seen[0]?.init.body));
    expect(body.system).toBe('You build apps.');
    expect(body.messages).toEqual([{ role: 'user', content: 'A counter.' }]);
    expect(String(seen[0]?.init.body)).not.toContain('sk-ant');
  });

  it('maps max_tokens to a length stop', async () => {
    const p = new AnthropicProvider({
      key: new MemoryKey('k-123456789'),
      model: 'm',
      fetch: fakeFetch(200, { content: [], stop_reason: 'max_tokens' }),
    });
    expect((await p.chat({ messages })).stopReason).toBe('length');
  });

  it('refuses to call without a key', async () => {
    const p = new AnthropicProvider({ key: new MemoryKey(''), model: 'm', fetch: fakeFetch(200, {}) });
    await expect(p.chat({ messages })).rejects.toThrow(/no API key/);
  });

  it('turns 401 into a non-retryable error that does not echo the key', async () => {
    const key = 'sk-ant-secret-abcdef';
    const p = new AnthropicProvider({
      key: new MemoryKey(key),
      model: 'm',
      fetch: fakeFetch(401, `bad key ${key}`),
    });
    const err = (await p.chat({ messages }).catch((e: unknown) => e)) as ProviderError;
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.retryable).toBe(false);
    expect(err.message).not.toContain(key);
  });

  it('marks 429 and 5xx as retryable', async () => {
    for (const status of [429, 503]) {
      const p = new AnthropicProvider({
        key: new MemoryKey('k-123456789'),
        model: 'm',
        fetch: fakeFetch(status, 'x'),
      });
      const err = (await p.chat({ messages }).catch((e: unknown) => e)) as ProviderError;
      expect(err.retryable).toBe(true);
      expect(err.status).toBe(status);
    }
  });
});

describe('OpenAIProvider', () => {
  it('posts chat completions to a custom base URL', async () => {
    const seen: Captured[] = [];
    const p = new OpenAIProvider({
      key: new MemoryKey('sk-openai-123456'),
      model: 'gpt-x',
      baseUrl: 'http://localhost:9999/v1/',
      fetch: fakeFetch(
        200,
        {
          choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 1 },
        },
        seen,
      ),
    });
    const res = await p.chat({ messages, temperature: 0 });
    expect(res.text).toBe('ok');
    expect(res.usage).toEqual({ inputTokens: 5, outputTokens: 1 });
    expect(seen[0]?.url).toBe('http://localhost:9999/v1/chat/completions');
    expect((seen[0]?.init.headers as Record<string, string>).authorization).toBe('Bearer sk-openai-123456');
  });

  it('works without a key for local compatible endpoints', async () => {
    const seen: Captured[] = [];
    const p = new OpenAIProvider({
      model: 'local',
      fetch: fakeFetch(200, { choices: [{ message: { content: null }, finish_reason: 'length' }] }, seen),
    });
    const res = await p.chat({ messages });
    expect(res.text).toBe('');
    expect(res.stopReason).toBe('length');
    expect((seen[0]?.init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('rejects an empty choices array and non-JSON bodies', async () => {
    const empty = new OpenAIProvider({ model: 'm', fetch: fakeFetch(200, { choices: [] }) });
    await expect(empty.chat({ messages })).rejects.toThrow(/no choices/);
    const html = new OpenAIProvider({ model: 'm', fetch: fakeFetch(200, '<html>') });
    await expect(html.chat({ messages })).rejects.toThrow(/not JSON/);
  });

  it('passes the abort signal to fetch and reports an AbortError', async () => {
    const ac = new AbortController();
    const p = new OpenAIProvider({
      model: 'm',
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    });
    const pending = p.chat({ messages, signal: ac.signal });
    ac.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reports network failures as retryable', async () => {
    const p = new OpenAIProvider({
      model: 'm',
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(p.chat({ messages })).rejects.toMatchObject({ retryable: true });
  });
});

describe('MemoryKey', () => {
  it('never serialises the raw key', () => {
    const k = new MemoryKey('  sk-live-abcdefghijklmnop  ');
    expect(k.reveal()).toBe('sk-live-abcdefghijklmnop');
    expect(JSON.stringify({ k })).not.toContain('abcdefgh');
    expect(String(k)).toBe('sk-l…mnop (24 chars)');
    expect(inspect(k)).not.toContain('abcdefgh');
    k.clear();
    expect(k.empty).toBe(true);
  });

  it('redacts short and empty values', () => {
    expect(redact('')).toBe('(empty)');
    expect(redact('abc')).toBe('••• (3 chars)');
  });
});

describe('ProxyProvider', () => {
  it('posts to /api/chat without any key and validates the reply', async () => {
    const { ProxyProvider } = await import('../src/index.js');
    const seen: Captured[] = [];
    const p = new ProxyProvider({
      url: 'https://proxy.example/',
      model: 'claude-a',
      fetch: fakeFetch(
        200,
        { text: 'ok', usage: { inputTokens: 1, outputTokens: 1 }, stopReason: 'end' },
        seen,
      ),
    });
    expect(await p.chat({ messages, maxTokens: 10 })).toEqual({
      text: 'ok',
      usage: { inputTokens: 1, outputTokens: 1 },
      model: 'claude-a',
      stopReason: 'end',
    });
    expect(seen[0]?.url).toBe('https://proxy.example/api/chat');
    expect(JSON.stringify(seen[0]?.init.headers)).not.toMatch(/key|authorization/i);
    const bad = new ProxyProvider({
      url: 'https://proxy.example',
      model: 'm',
      fetch: fakeFetch(200, { nope: true }),
    });
    await expect(bad.chat({ messages })).rejects.toThrow(/malformed/);
  });
});
