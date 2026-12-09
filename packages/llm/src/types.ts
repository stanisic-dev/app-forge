/** A single chat message. The agent only needs plain text turns. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  /** Upper bound for the reply length. Adapters pass it through as-is. */
  maxTokens?: number;
  temperature?: number;
  /** Cancels the HTTP request (or the mock delay) when aborted. */
  signal?: AbortSignal;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatResult {
  text: string;
  usage: Usage;
  model: string;
  /** Normalised stop reason: `end` (model finished), `length` (hit maxTokens) or `other`. */
  stopReason: 'end' | 'length' | 'other';
}

/** Everything the agent knows about a model provider. */
export interface Provider {
  readonly id: string;
  readonly model: string;
  chat(req: ChatRequest): Promise<ChatResult>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
