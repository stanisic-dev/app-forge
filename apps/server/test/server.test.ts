import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { loadConfig, validateConfig } from '../src/config.js';
import { RateLimiter, createProxy } from '../src/server.js';

const env = {
  APP_FORGE_SERVER_ENABLED: '1',
  APP_FORGE_UPSTREAM_KEY: 'sk-server-side-secret',
  APP_FORGE_ALLOWED_MODELS: 'claude-a,claude-b',
  APP_FORGE_ALLOWED_ORIGINS: 'https://app.example',
  APP_FORGE_RATE_LIMIT: '3',
  APP_FORGE_MAX_BODY: '2000',
};

let server: Server | null = null;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

async function start(
  overrides: Record<string, string> = {},
  upstream?: (url: string, init: RequestInit) => Promise<Response>,
) {
  const seen: { url: string; headers: Record<string, string>; body: string }[] = [];
  const fetchImpl =
    upstream ??
    (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: 'hi' }],
          usage: { input_tokens: 3, output_tokens: 1 },
          stop_reason: 'end_turn',
        }),
        { status: 200 },
      );
    });
  server = createProxy(loadConfig({ ...env, ...overrides }), fetchImpl);
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { base, post, seen };
}

const ok = { model: 'claude-a', messages: [{ role: 'user', content: 'hello' }], maxTokens: 999999 };

describe('config', () => {
  it('is off by default and explains why it will not start', () => {
    expect(validateConfig(loadConfig({}))).toEqual([
      'the proxy is off by default; set APP_FORGE_SERVER_ENABLED=1 to run it',
      'APP_FORGE_UPSTREAM_KEY is not set',
      'APP_FORGE_ALLOWED_MODELS is empty',
    ]);
    expect(validateConfig(loadConfig(env))).toEqual([]);
    expect(validateConfig(loadConfig({ ...env, APP_FORGE_RATE_LIMIT: '0' }))).toEqual([
      'APP_FORGE_RATE_LIMIT must be > 0',
    ]);
    expect(loadConfig({ ...env, APP_FORGE_PROVIDER: 'openai' }).provider).toBe('openai');
  });
});

describe('proxy', () => {
  it('forwards an allowed request with the server key and caps maxTokens', async () => {
    const { post, seen } = await start({ APP_FORGE_MAX_TOKENS: '500' });
    const res = await post(ok);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ text: 'hi', usage: { inputTokens: 3, outputTokens: 1 } });
    expect(seen[0]?.headers['x-api-key']).toBe('sk-server-side-secret');
    expect(JSON.parse(seen[0]!.body).max_tokens).toBe(500);
  });

  it('refuses unknown models, bad messages, bad json, big bodies and non-json', async () => {
    const { post } = await start({ APP_FORGE_RATE_LIMIT: '50' });
    expect((await post({ ...ok, model: 'other' })).status).toBe(400);
    expect((await post({ ...ok, messages: [{ role: 'tool', content: 'x' }] })).status).toBe(400);
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ ...ok, messages: [{ role: 'user', content: 'x'.repeat(5000) }] })).status).toBe(413);
    expect((await post(ok, { 'content-type': 'text/plain' })).status).toBe(415);
  });

  it('enforces CORS origins and answers preflight', async () => {
    const { base, post } = await start({ APP_FORGE_RATE_LIMIT: '50' });
    expect((await post(ok, { origin: 'https://evil.example' })).status).toBe(403);
    const good = await post(ok, { origin: 'https://app.example' });
    expect(good.headers.get('access-control-allow-origin')).toBe('https://app.example');
    const pre = await fetch(`${base}/api/chat`, {
      method: 'OPTIONS',
      headers: { origin: 'https://app.example' },
    });
    expect(pre.status).toBe(204);
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    expect((await fetch(`${base}/other`)).status).toBe(404);
  });

  it('rate-limits per client and never leaks the upstream key in errors', async () => {
    const { post } = await start(
      {},
      async () => new Response('denied sk-server-side-secret', { status: 401 }),
    );
    const first = await post(ok);
    expect(first.status).toBe(502);
    expect(await first.text()).not.toContain('sk-server-side-secret');
    await post(ok);
    await post(ok);
    expect((await post(ok)).status).toBe(429);
  });

  it('maps upstream 429 and network failures', async () => {
    const limited = await start({}, async () => new Response('slow down', { status: 429 }));
    expect((await limited.post(ok)).status).toBe(429);
    await new Promise<void>((r) => server!.close(() => r()));
    const down = await start({}, async () => {
      throw new TypeError('connect ECONNREFUSED');
    });
    const res = await down.post(ok);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ retryable: true });
  });
});

describe('RateLimiter', () => {
  it('resets after a minute', () => {
    let t = 0;
    const rl = new RateLimiter(2, () => t);
    expect([rl.allow('a'), rl.allow('a'), rl.allow('a'), rl.allow('b')]).toEqual([true, true, false, true]);
    t = 60_000;
    expect(rl.allow('a')).toBe(true);
  });
});
