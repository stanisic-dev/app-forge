# ADR 0002: Run generated code in an opaque-origin iframe with an injected CSP

- Status: accepted
- Date: 2026-12-09

## Context

The preview runs code a model wrote a second ago. It must not read the host page, the
in-memory API key, cookies or storage, must not call the network (exfiltration) and must
not navigate the user away. It also has to reload instantly on every file change and work
on a static host such as GitHub Pages, with no second origin to serve it from.

## Decision

- The preview is one HTML document built from the virtual file system: local CSS and JS are
  inlined, external references are dropped, `<base>` and meta refresh are removed, and
  inlined text cannot close its `<script>`/`<style>` element.
- It is loaded with `srcdoc` into `<iframe sandbox="allow-scripts allow-forms">`. No
  `allow-same-origin`, so the frame has an opaque origin. No modals, popups or top
  navigation.
- A CSP meta tag is the first thing in `<head>`: `default-src 'none'`, inline scripts and
  styles only, `data:`/`blob:` images, `connect-src 'none'`, `form-action 'none'`,
  `frame-src 'none'`, `base-uri 'none'`. The iframe also gets the same policy in its `csp`
  attribute where the browser supports it.
- A small bootstrap replaces `localStorage`/`sessionStorage` (which throw in an opaque
  origin) with in-memory versions and forwards `console` output and errors with
  `postMessage`. The host only accepts messages whose `source` is the preview frame.

## Consequences

- An e2e test probes the real browser: parent access throws `SecurityError`, `fetch` and
  images to other hosts never reach the network, form submits fire handlers but send
  nothing, and storage works in memory.
- Generated apps cannot use CDNs, web fonts or ES modules in the browser preview. The
  system prompt says so and the static checker reports it, so the model fixes it itself.
- `allow-forms` was added after the first e2e run: without it a sandboxed frame does not
  even dispatch `submit`, which broke every generated form.
- Storage does not persist across preview reloads. That is fine for a preview.
