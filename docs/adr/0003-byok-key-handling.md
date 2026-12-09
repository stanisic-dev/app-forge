# ADR 0003: Bring your own key, held in memory only

- Status: accepted
- Date: 2026-12-09

## Context

The public demo must work without anybody's key (Replay and Demo modes). People who want a
real model should be able to use their own key without trusting a server of mine.

## Decision

- The key is wrapped in `MemoryKey` as soon as it is pasted and the input is cleared.
  `MemoryKey` has no enumerable value: `JSON.stringify`, `String()` and Node's inspect all
  print a redacted form, so it cannot end up in events, logs or storage by accident.
- It is never written to `localStorage`, `sessionStorage`, cookies or the URL. Reloading the
  tab forgets it; "Forget key" clears it at once.
- Requests go straight from the browser to `api.anthropic.com` (with the
  `anthropic-dangerous-direct-browser-access` header) or to the OpenAI-compatible base URL
  the user typed (https only). The dialog shows the exact host the key will be sent to.
- Error messages from providers never include the key.
- The optional proxy (`apps/server`) is for people who prefer server-side keys. It is off
  unless `APP_FORGE_SERVER_ENABLED=1`, has a model allowlist, exact-origin CORS, body and
  token limits and a per-IP rate limit.

## Consequences

- The e2e suite intercepts all traffic in Your-key mode and asserts that exactly one host
  received the key, and that it appears nowhere in storage, the DOM or the UI state.
- A malicious browser extension or an XSS in the host page could still read memory. The
  host page therefore escapes all model output and never evaluates it outside the sandbox.
- Cost is an estimate from prices the user enters; there is no billing data in the browser.
