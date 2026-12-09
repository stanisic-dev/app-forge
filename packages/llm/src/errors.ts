/** An HTTP or protocol failure from a provider. The key is never part of the message. */
export class ProviderError extends Error {
  override readonly name = 'ProviderError';
  constructor(
    message: string,
    readonly status: number | undefined,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export class AbortedError extends Error {
  override readonly name = 'AbortError';
  constructor(message = 'aborted') {
    super(message);
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new AbortedError();
}

/** Maps an HTTP status to a ProviderError with a short, key-free message. */
export function errorForStatus(provider: string, status: number, detail: string): ProviderError {
  const short = detail.replace(/\s+/g, ' ').slice(0, 200);
  if (status === 401 || status === 403) {
    return new ProviderError(`${provider}: the API key was rejected (${status})`, status, false);
  }
  if (status === 429) return new ProviderError(`${provider}: rate limited (429) ${short}`, status, true);
  if (status >= 500) return new ProviderError(`${provider}: server error ${status} ${short}`, status, true);
  return new ProviderError(`${provider}: request failed ${status} ${short}`, status, false);
}
