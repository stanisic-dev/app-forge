import type { Usage } from './types.js';

/** USD per one million tokens. Set these to your own plan's prices. */
export interface Price {
  input: number;
  output: number;
}

export function costUsd(usage: Usage, price: Price | undefined): number {
  if (!price) return 0;
  return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
}

export function addUsage(a: Usage, b: Usage): Usage {
  return { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens };
}
