import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  AnthropicProvider,
  MemoryKey,
  OpenAIProvider,
  ProviderError,
  type ChatMessage,
  type FetchLike,
  type Provider,
} from '@app-forge/llm';
import type { ServerConfig } from './config.js';

/** Fixed-window limiter per key. Small on purpose: this proxy is for one team, not the internet. */
export class RateLimiter {
  readonly #hits = new Map<string, { windowStart: number; count: number }>();
  constructor(
    readonly perMinute: number,
    readonly now: () => number = Date.now,
  ) {}
  allow(key: string): boolean {
    const t = this.now();
    const h = this.#hits.get(key);
    if (!h || t - h.windowStart >= 60_000) {
      this.#hits.set(key, { windowStart: t, count: 1 });
      return true;
    }
    h.count++;
    return h.count <= this.perMinute;
  }
}

interface ChatBody {
  model?: unknown;
  messages?: unknown;
  maxTokens?: unknown;
}

function isMessages(v: unknown): v is ChatMessage[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 200 &&
    v.every(
      (m) =>
        m &&
        typeof m === 'object' &&
        ['system', 'user', 'assistant'].includes((m as ChatMessage).role) &&
        typeof (m as ChatMessage).content === 'string',
    )
  );
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createProxy(config: ServerConfig, fetchImpl?: FetchLike): Server {
  const key = new MemoryKey(config.apiKey ?? '');
  const limiter = new RateLimiter(config.rateLimitPerMinute);
  const providerFor = (model: string): Provider =>
    config.provider === 'anthropic'
      ? new AnthropicProvider({
          key,
          model,
          ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
          ...(fetchImpl ? { fetch: fetchImpl } : {}),
        })
      : new OpenAIProvider({
          key,
          model,
          ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
          ...(fetchImpl ? { fetch: fetchImpl } : {}),
        });

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    const cors: Record<string, string> = {};
    if (origin) {
      if (!config.allowedOrigins.includes(origin)) return send(res, 403, { error: 'origin not allowed' });
      cors['access-control-allow-origin'] = origin;
      cors.vary = 'origin';
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors,
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '600',
      });
      return res.end();
    }
    if (req.url === '/healthz' && req.method === 'GET')
      return send(res, 200, { ok: true, provider: config.provider }, cors);
    if (req.url !== '/api/chat' || req.method !== 'POST') return send(res, 404, { error: 'not found' }, cors);
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json'))
      return send(res, 415, { error: 'json only' }, cors);
    const ip = req.socket.remoteAddress ?? 'unknown';
    if (!limiter.allow(ip))
      return send(res, 429, { error: 'rate limited' }, { ...cors, 'retry-after': '60' });

    let body: ChatBody;
    try {
      body = JSON.parse(await readBody(req, config.maxBodyBytes)) as ChatBody;
    } catch (err) {
      const status = (err as { status?: number }).status ?? 400;
      return send(res, status, { error: status === 413 ? 'body too large' : 'invalid json' }, cors);
    }
    if (typeof body.model !== 'string' || !config.allowedModels.includes(body.model))
      return send(res, 400, { error: 'model not allowed' }, cors);
    if (!isMessages(body.messages)) return send(res, 400, { error: 'invalid messages' }, cors);
    const maxTokens = Math.min(Number(body.maxTokens) || config.maxTokens, config.maxTokens);

    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ac.abort();
    });
    try {
      const result = await providerFor(body.model).chat({
        messages: body.messages,
        maxTokens,
        signal: ac.signal,
      });
      return send(res, 200, result, cors);
    } catch (err) {
      if (err instanceof ProviderError)
        return send(
          res,
          err.status === 429 ? 429 : 502,
          { error: err.message, retryable: err.retryable },
          cors,
        );
      return send(res, 502, { error: 'upstream failed', retryable: true }, cors);
    }
  });
}
