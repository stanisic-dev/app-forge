import { AbortedError, ProviderError, errorForStatus, isAbortError } from './errors.js';
import type { FetchLike } from './types.js';

export async function postJson(
  provider: string,
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) throw new AbortedError();
    throw new ProviderError(`${provider}: network error`, undefined, true);
  }
  const text = await res.text();
  if (!res.ok) throw errorForStatus(provider, res.status, text);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProviderError(`${provider}: response was not JSON`, res.status, false);
  }
}

export function defaultFetch(): FetchLike {
  return (input, init) => globalThis.fetch(input, init);
}
