# ADR 0004: Cancellation is cooperative, between whole actions

- Status: accepted
- Date: 2026-12-09

## Context

The user can press Stop at any moment, or type a new instruction while the agent is
working. A stopped run must leave the project in a state the next run can continue from:
no half-written files, and a history that tells the model what did not happen.

## Decision

- One `AbortSignal` per run. It is passed to the provider call (the HTTP request is
  aborted), to retry back-off sleeps and to the optional pause between actions.
- The loop checks the signal before every model call and before every action. Actions are
  atomic: a `<write>` either replaces the whole file or does nothing.
- When a stop lands between actions, the history gets
  `[stopped by the user; N remaining action(s) were not applied]`, so a resumed model knows
  which files it still has to write.
- A stopped run emits exactly one `done` with `reason: "cancelled"`. A model call that was
  aborted in flight never counts as a consumed reply.
- `Session.send` while a run is active means "interrupt": it aborts, waits for the run's
  `done`, then starts the new instruction with the same history and files.

## Consequences

- Tests cover a stop after the first of three writes, a stop during the model call, a stop
  during the demo pause and an interrupt-and-resume through `Session`.
- A stop cannot interrupt the middle of a single static check. Checks take milliseconds,
  so this is acceptable.
- Tokens already spent on an aborted reply are lost; the meter only counts replies that
  arrived.
