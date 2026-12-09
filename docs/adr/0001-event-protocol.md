# ADR 0001: One versioned event stream between the agent and everything else

- Status: accepted
- Date: 2026-12-09

## Context

The UI needs to show a plan, file diffs, check output, token usage and the end of a run
while the run is still going. The same data has to be recorded for a replay demo and
asserted on in tests. Callbacks per concern (onPlan, onDiff, …) would multiply with every
feature and would not serialise.

## Decision

The agent emits a single ordered stream of plain JSON events, typed as a discriminated
union (`AgentEvent`). Every event carries `v` (protocol version), `runId`, `seq` (monotonic
across all runs of a session) and `at` (ms since the session started). `file_diff` carries
both a unified patch and the full new text. A run always ends with exactly one `done`
(`finished`, `cancelled`, `max_iterations`) or one `error`.

`validateEvents` checks version, known types and ordering; the replay loader refuses
anything that fails it.

## Consequences

- The UI is a pure reducer over events, which made it easy to test without a browser and
  to seek backwards in a replay by re-applying events from the start.
- A recording is just the stream plus metadata. The e2e suite compares the replayed final
  state with the recording itself.
- Shipping the full text in `file_diff` makes recordings larger (the demo recording is
  ~57 KB) but means a replay never has to apply patches.
- Breaking changes need a new `v` and a migration for old recordings.
