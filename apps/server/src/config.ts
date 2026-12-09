export interface ServerConfig {
  enabled: boolean;
  port: number;
  host: string;
  /** Exact origins allowed to call the proxy (CORS). Empty = same-origin only. */
  allowedOrigins: string[];
  /** Models the proxy will forward. Anything else is refused. */
  allowedModels: string[];
  provider: 'anthropic' | 'openai';
  baseUrl: string | undefined;
  apiKey: string | undefined;
  /** Requests per minute per client IP. */
  rateLimitPerMinute: number;
  maxBodyBytes: number;
  maxTokens: number;
}

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  return {
    enabled: env.APP_FORGE_SERVER_ENABLED === '1',
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '127.0.0.1',
    allowedOrigins: list(env.APP_FORGE_ALLOWED_ORIGINS),
    allowedModels: list(env.APP_FORGE_ALLOWED_MODELS),
    provider: env.APP_FORGE_PROVIDER === 'openai' ? 'openai' : 'anthropic',
    baseUrl: env.APP_FORGE_UPSTREAM_URL,
    apiKey: env.APP_FORGE_UPSTREAM_KEY,
    rateLimitPerMinute: Number(env.APP_FORGE_RATE_LIMIT ?? 20),
    maxBodyBytes: Number(env.APP_FORGE_MAX_BODY ?? 400_000),
    maxTokens: Number(env.APP_FORGE_MAX_TOKENS ?? 8000),
  };
}

/** Returns a list of reasons the server must not start. */
export function validateConfig(c: ServerConfig): string[] {
  const errors: string[] = [];
  if (!c.enabled) errors.push('the proxy is off by default; set APP_FORGE_SERVER_ENABLED=1 to run it');
  if (!c.apiKey) errors.push('APP_FORGE_UPSTREAM_KEY is not set');
  if (!c.allowedModels.length) errors.push('APP_FORGE_ALLOWED_MODELS is empty');
  if (!(c.rateLimitPerMinute > 0)) errors.push('APP_FORGE_RATE_LIMIT must be > 0');
  return errors;
}
