import { ProviderError } from './errors.js';
import { defaultFetch, postJson } from './http.js';
import type { MemoryKey } from './redact.js';
import type { ChatRequest, ChatResult, FetchLike, Provider } from './types.js';

export interface AnthropicOptions {
  key: MemoryKey;
  model: string;
  baseUrl?: string;
  fetch?: FetchLike;
  /** Required when calling from a browser with the user's own key. */
  browser?: boolean;
}

interface AnthropicResponse {
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
  model?: string;
  stop_reason?: string;
}

export class AnthropicProvider implements Provider {
  readonly id = 'anthropic';
  readonly model: string;
  readonly #key: MemoryKey;
  readonly #baseUrl: string;
  readonly #fetch: FetchLike;
  readonly #browser: boolean;

  constructor(opts: AnthropicOptions) {
    this.model = opts.model;
    this.#key = opts.key;
    this.#baseUrl = (opts.baseUrl ?? 'https://api.anthropic.com').replace(/\/$/, '');
    this.#fetch = opts.fetch ?? defaultFetch();
    this.#browser = opts.browser ?? false;
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    if (this.#key.empty) throw new ProviderError('anthropic: no API key set', undefined, false);
    const system = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const messages = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    const headers: Record<string, string> = {
      'x-api-key': this.#key.reveal(),
      'anthropic-version': '2023-06-01',
    };
    if (this.#browser) headers['anthropic-dangerous-direct-browser-access'] = 'true';
    const json = (await postJson(
      'anthropic',
      this.#fetch,
      `${this.#baseUrl}/v1/messages`,
      headers,
      {
        model: this.model,
        max_tokens: req.maxTokens ?? 4096,
        ...(system ? { system } : {}),
        messages,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      },
      req.signal,
    )) as AnthropicResponse;
    const text = (json.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('');
    return {
      text,
      model: json.model ?? this.model,
      usage: { inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 },
      stopReason:
        json.stop_reason === 'end_turn' ? 'end' : json.stop_reason === 'max_tokens' ? 'length' : 'other',
    };
  }
}
