import { ProviderError } from './errors.js';
import { defaultFetch, postJson } from './http.js';
import type { MemoryKey } from './redact.js';
import type { ChatRequest, ChatResult, FetchLike, Provider } from './types.js';

export interface OpenAIOptions {
  /** Optional: some OpenAI-compatible endpoints (a local proxy) need no key. */
  key?: MemoryKey;
  model: string;
  baseUrl?: string;
  fetch?: FetchLike;
}

interface OpenAIResponse {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model?: string;
}

/** OpenAI Chat Completions, or any endpoint that speaks the same protocol. */
export class OpenAIProvider implements Provider {
  readonly id = 'openai';
  readonly model: string;
  readonly #key: MemoryKey | undefined;
  readonly #baseUrl: string;
  readonly #fetch: FetchLike;

  constructor(opts: OpenAIOptions) {
    this.model = opts.model;
    this.#key = opts.key;
    this.#baseUrl = (opts.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    this.#fetch = opts.fetch ?? defaultFetch();
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const headers: Record<string, string> = {};
    if (this.#key && !this.#key.empty) headers.authorization = `Bearer ${this.#key.reveal()}`;
    const json = (await postJson(
      'openai',
      this.#fetch,
      `${this.#baseUrl}/chat/completions`,
      headers,
      {
        model: this.model,
        messages: req.messages,
        ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      },
      req.signal,
    )) as OpenAIResponse;
    const choice = json.choices?.[0];
    if (!choice) throw new ProviderError('openai: response had no choices', undefined, false);
    return {
      text: choice.message?.content ?? '',
      model: json.model ?? this.model,
      usage: {
        inputTokens: json.usage?.prompt_tokens ?? 0,
        outputTokens: json.usage?.completion_tokens ?? 0,
      },
      stopReason:
        choice.finish_reason === 'stop' ? 'end' : choice.finish_reason === 'length' ? 'length' : 'other',
    };
  }
}
