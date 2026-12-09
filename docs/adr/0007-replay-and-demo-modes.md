# ADR 0007: Replay a real recording; drive the Demo with the same recording

- Status: accepted
- Date: 2026-12-09

## Context

The project page has to show the product working for anyone, with no key and no server.
A hand-written fake would not show what a real model does; a live key on a public page is
not an option.

## Decision

- `tools/record-session.ts` runs the real agent against any OpenAI-compatible endpoint
  (URL from the environment, never stored) with a call budget, stops the first run after
  two file writes, then resumes with a follow-up. The event stream is saved as JSON.
- **Replay** plays that stream with shaped timing: model waits over 1.4 s are shortened
  and labelled with the real wait; diffs get a short minimum display time. Pause, step,
  speed and scrubbing (backwards re-applies from the start) are supported.
- **Demo** rebuilds each recorded model reply from the events (`turnsFromRecording`) and
  feeds them to the real `Session` through `MockProvider`, so Stop and interrupt are real.
  The UI says plainly that typed text does not change the scripted replies.

## Consequences

- e2e runs against the replay and asserts the final files equal the recording, and that
  the generated app works inside the sandbox.
- A unit test proves the Demo script drives the real loop to the same files as the events.
- Re-recording is one command; the recording is data, reviewable in a PR.
