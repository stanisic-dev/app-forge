/**
 * Records a real agent session into the Replay format.
 *
 *   APP_FORGE_BASE_URL=http://localhost:8000/v1 APP_FORGE_MODEL=some-model \
 *     npx tsx tools/record-session.ts apps/web/public/replays/habit-tracker.json
 *
 * Talks to any OpenAI-compatible endpoint (APP_FORGE_API_KEY optional). The endpoint URL is
 * read from the environment and is never written into the recording. The first run is
 * stopped after STOP_AFTER file writes to record a real interrupt, then a follow-up
 * instruction resumes the same session.
 */
import { writeFile } from 'node:fs/promises';
import { MemoryKey, OpenAIProvider, type ChatRequest, type Provider } from '@app-forge/llm';
import { Session, validateEvents, type Recording } from '@app-forge/agent';

const baseUrl = process.env.APP_FORGE_BASE_URL;
const model = process.env.APP_FORGE_MODEL;
const out = process.argv[2] ?? 'recording.json';
const MAX_CALLS = Number(process.env.APP_FORGE_MAX_CALLS ?? 30);
const STOP_AFTER = Number(process.env.APP_FORGE_STOP_AFTER ?? 2);

const PROMPTS = [
  'A habit tracker with dark mode. Add a habit by name, tick it off for each day of the current week (Mon-Sun), show the current streak per habit, delete a habit, and keep everything in localStorage. A light/dark toggle in the header that remembers the choice.',
  "Continue from where you stopped, and add a weekly completion bar at the top that shows how many of this week's checkboxes are ticked.",
];

if (!baseUrl || !model) {
  console.error('Set APP_FORGE_BASE_URL and APP_FORGE_MODEL.');
  process.exit(2);
}

const inner = new OpenAIProvider({
  baseUrl,
  model,
  ...(process.env.APP_FORGE_API_KEY ? { key: new MemoryKey(process.env.APP_FORGE_API_KEY) } : {}),
});
let calls = 0;
const provider: Provider = {
  id: 'recorder',
  model,
  async chat(req: ChatRequest) {
    if (++calls > MAX_CALLS) throw new Error(`call budget of ${MAX_CALLS} used up`);
    const t = Date.now();
    const res = await inner.chat({ ...req, temperature: 0.2 });
    console.error(
      `call ${calls}: ${Date.now() - t} ms, ${res.usage.inputTokens} in / ${res.usage.outputTokens} out`,
    );
    return res;
  },
};

const session = new Session({ provider, maxIterations: 8 });
let writes = 0;
let interrupted = false;
session.subscribe((e) => {
  console.error(
    `[${e.runId} #${e.seq} +${e.at}ms] ${e.type}${'path' in e ? ` ${e.path}` : ''}${e.type === 'check_result' ? ` ok=${e.ok}` : ''}`,
  );
  if (e.type === 'file_diff' && !interrupted && ++writes >= STOP_AFTER) {
    interrupted = true;
    void session.stop();
  }
});

const first = await session.send(PROMPTS[0]!);
console.error('run 1:', first.reason);
const second = await session.send(PROMPTS[1]!);
console.error('run 2:', second.reason);

const problems = validateEvents(session.events);
if (problems.length) throw new Error(`invalid events: ${problems.join('; ')}`);
const recording: Recording = {
  format: 'app-forge.recording',
  version: 1,
  title: 'Habit tracker with dark mode',
  model,
  recordedAt: new Date().toISOString(),
  prompts: PROMPTS,
  events: session.events,
};
await writeFile(out, JSON.stringify(recording, null, 1) + '\n');
console.error(`wrote ${session.events.length} events from ${calls} model calls to ${out}`);
