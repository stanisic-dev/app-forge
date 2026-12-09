import { ProviderError } from './errors.js';
import { defaultFetch, postJson } from './http.js';
import type { ChatRequest, ChatResult, FetchLike, Provider } from './types.js';

/**
 * Talks to the optional app-forge proxy (`apps/server`), which holds the key server-side.
 * The browser sends no key at all in this mode.
 */
export class ProxyProvider implements Provider {
  readonly id = 'proxy';
  readonly model: string;
  readonly #url: string;
  readonly #fetch: FetchLike;

  constructor(opts: { url: string; model: string; fetch?: FetchLike }) {
    this.model = opts.model;
    this.#url = `${opts.url.replace(/\/$/, '')}/api/chat`;
    this.#fetch = opts.fetch ?? defaultFetch();
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const json = (await postJson(
      'proxy',
      this.#fetch,
      this.#url,
      {},
      {
        model: this.model,
        messages: req.messages,
        ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}),
      },
      req.signal,
    )) as Partial<ChatResult>;
    if (typeof json.text !== 'string' || !json.usage)
      throw new ProviderError('proxy: malformed response', undefined, false);
    return {
      text: json.text,
      usage: json.usage,
      model: json.model ?? this.model,
      stopReason: json.stopReason ?? 'other',
    };
  }
}
