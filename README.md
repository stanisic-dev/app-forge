<!-- app-forge · README styled per stanisic-dev README-STYLE.md -->
<p align="center">
  <a href="https://stanisic-dev.github.io/app-forge/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.png">
      <source media="(prefers-color-scheme: light)" srcset="docs/media/banner-light.png">
      <img alt="app-forge — Describe an app. Watch an AI agent build it." src="docs/media/banner-dark.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/stanisic-dev/app-forge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/stanisic-dev/app-forge/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/app-forge/releases"><img alt="Release" src="https://img.shields.io/github/v/release/stanisic-dev/app-forge?style=flat-square&color=ff8a3d"></a>
  <a href="https://github.com/stanisic-dev/app-forge"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="https://stanisic-dev.github.io/app-forge/"><img alt="Live demo" src="https://img.shields.io/badge/demo-live-ff5a1f?style=flat-square&logo=googlechrome&logoColor=white"></a>
  <a href="https://github.com/stanisic-dev/app-forge"><img alt="Node" src="https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/app-forge"><img alt="Vite" src="https://img.shields.io/badge/Vite-6-646cff?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/app-forge"><img alt="CodeMirror" src="https://img.shields.io/badge/CodeMirror-6-d30707?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/app-forge"><img alt="Playwright" src="https://img.shields.io/badge/e2e-Playwright-2ead33?style=flat-square"></a>
</p>

# app-forge

**Describe an app. Watch an AI agent build it.**

Describe a small web app by typing or speaking. An agent plans it, writes the files, runs checks, fixes what
fails and shows the result in a live preview. You see every step while it happens: the plan, each file change
as a diff, the check output and the preview reloading. You can press **Stop** at any moment, or type a new
instruction while it is still working; it stops cleanly and continues from the files it has.

<p align="center">
  <a href="https://stanisic-dev.github.io/app-forge/"><img alt="Open the live demo" src="https://img.shields.io/badge/%E2%96%B6%20%20Live%20demo-stanisic--dev.github.io%2Fapp--forge-ff5a1f?style=for-the-badge"></a>
</p>

Plays back a real recorded session (no key needed),
has a Demo mode that runs the real agent loop on a scripted model, and a "Your key" mode for a real model.

![app-forge: prompt, plan, diffs, preview, Stop, resume](docs/media/hero.gif)

<sub>[Full-resolution MP4](docs/media/hero.mp4) · prompt → plan → diffs → preview → **Stop** mid-way → new instruction → finished app.</sub>

## Background

I build internal tools for Formion, my trading platform, and Vendreel, my AI video and content studio, with an
app studio that turns a spoken description into a running page. Two things mattered most in daily use: seeing
what the agent is doing _while_ it does it, and being able to stop it the moment it goes the wrong way without
losing what was already good. The generated code also had to be kept on a short leash, because it runs right
next to the tool that holds the API key.

This repository is that idea rebuilt from scratch as an open, tested project: a small monorepo with an agent
loop, a provider layer, a browser sandbox and a UI, each in its own package with its own tests.

## What it does

- **Text or voice input.** The mic button uses the Web Speech API; dictated text lands in the prompt box.
- **Agent loop.** Plan → edit → check → fix, up to an iteration cap. `finish` is only accepted when the checks
  pass on the current files; otherwise the failures go back to the model.
- **Live view of every step.** Plan timeline with step states, activity log, file tree with `+/−` counts,
  CodeMirror diff and code views, and a preview that rebuilds on every write with a reload counter.
- **Stop and interrupt.** One `AbortSignal` per run: the HTTP call is aborted, no file is ever half-written,
  and the model is told which actions were not applied. Sending a new instruction while a run is active stops it
  and resumes with the full history.
- **Sandboxed preview.** Generated code runs in an opaque-origin `srcdoc` iframe with a strict CSP: no network,
  no access to the host page, no navigation. Console output and errors come back to a console panel.
- **Static checks.** JavaScript syntax (acorn), missing or external references, CSS braces, `eval`, native
  dialogs, `document.write`, modules the preview cannot run.
- **Any model.** Anthropic and OpenAI-compatible adapters; replies use a small text protocol, so no tool-calling
  support is needed. Your key stays in the tab's memory and goes only to the provider host you pick.
- **Token and cost meter**, dark and light themes, phone layout with panel tabs.

| Workspace (dark)                                  | Workspace (light)                                   |
| ------------------------------------------------- | --------------------------------------------------- |
| ![workspace, dark](docs/media/workspace-dark.png) | ![workspace, light](docs/media/workspace-light.png) |

| Your key                                    | Phone                                       |
| ------------------------------------------- | ------------------------------------------- |
| ![your key dialog](docs/media/your-key.png) | ![phone layout](docs/media/phone-agent.png) |

## Quick start

```bash
npm ci
npm run dev        # http://localhost:5173 — Replay and Demo work without a key
npm run verify     # types, lint, format, unit + coverage, build, Playwright e2e, privacy scan
```

Playwright needs a browser once: `npx playwright install chromium`.

## How it works

```mermaid
flowchart LR
  UI[apps/web] -- instruction / Stop --> S[Session] --> A[runAgent]
  A -- chat + AbortSignal --> P[Provider: Anthropic / OpenAI / Mock / Proxy]
  A -- write / read / list --> FS[(VirtualFS)]
  A -- check --> C[static checks]
  A -- AgentEvent stream --> UI
  UI -- files --> B[buildPreview + CSP] --> F[[sandboxed iframe]]
  F -- console / errors --> UI
```

A reply from the model is plain text with a few tags:

```text
<plan>
1. Markup with a form and a week grid
2. Styles for light and dark
3. Logic and localStorage
</plan>
<write path="index.html">…whole file…</write>
<write path="style.css">…whole file…</write>
<check/>
```

The agent applies each action in order and turns it into an event (`plan`, `file_diff`, `check_result`, `usage`,
`done`, …). The UI is a pure reducer over those events, which is also what makes Replay possible: a recording is
the event stream of a real run. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the
[ADRs](docs/adr/).

### Packages

| Path                                   | What it is                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| [`packages/llm`](packages/llm)         | `Provider` interface, Anthropic / OpenAI-compatible / proxy / mock adapters, `MemoryKey`                            |
| [`packages/sandbox`](packages/sandbox) | Virtual FS, Myers diff and unified patches, static checks, preview builder and policy, optional Node + esbuild mode |
| [`packages/agent`](packages/agent)     | The loop, the text action protocol, the event protocol, `Session` (interrupt and resume)                            |
| [`apps/web`](apps/web)                 | Vite + TypeScript UI, CodeMirror, replay player, voice input                                                        |
| [`apps/server`](apps/server)           | Optional proxy for server-side keys, off by default                                                                 |

### Modes

- **Replay** plays a session I recorded with a real model building "a habit tracker with dark mode". The first
  run was stopped after two files on purpose and resumed with a follow-up, so the recording shows a real
  interrupt. Long model waits are shortened and labelled with the real duration. Pause, step, scrub, 1×/2×/4×.
- **Demo** runs the real agent loop against a scripted model whose replies are rebuilt from that recording.
  Stop and interrupt are real; typed text does not change the scripted replies.
- **Your key** talks to Anthropic, or to any OpenAI-compatible endpoint over https, straight from the browser.
- **Proxy** (optional): `apps/server` keeps a key on a server you run. It refuses to start unless
  `APP_FORGE_SERVER_ENABLED=1` and has a model allowlist, exact-origin CORS, body/token caps and a rate limit.
  See `.env.example` and `docker compose --profile proxy up`.

## Tests

- **Unit and integration (Vitest, 88 tests, ~98% line coverage):** the agent loop with `MockProvider` —
  cancellation mid-edit, cancellation during a model call, recovery after a failing check, finish rejected while
  checks fail, the iteration cap, retries, interrupt-and-resume through `Session`; adapter request shapes and
  error mapping; Myers diff checked against an LCS on 300 random cases; preview escaping and policy; the UI
  store and replay player; the proxy over real HTTP.
- **End to end (Playwright):** replay ends with exactly the recorded files and the generated app works inside
  the sandbox; pause/step/scrub; diff view; Demo Stop and resume; interrupt; Your-key mode with intercepted
  network (the key reaches exactly one host and appears nowhere in storage, DOM or state); sandbox escape
  probes in a real browser (parent access, fetch, images, form targets, navigation); phone layout.
- CI runs on Node 20, 22 and 24 (Linux) plus macOS and Windows, then e2e and a secrets/private-host scan.

## Tech stack

- TypeScript (strict), Node.js ≥ 20, Vite 6
- CodeMirror 6 editor, sandboxed iframe preview
- LLM agent loop with your own API key (BYOK), or a recorded replay
- Unit tests + Playwright e2e, GitHub Actions, GitHub Pages


## Project structure

```text
.editorconfig
.env.example
.gitattributes
.nvmrc
.prettierignore
.prettierrc.json
CHANGELOG.md
CONTRIBUTING.md
Dockerfile
ROADMAP.md
SECURITY.md
apps/server/
apps/web/
docker-compose.yml
e2e/byok.spec.ts
e2e/demo.spec.ts
e2e/helpers.ts
e2e/layout.spec.ts
e2e/replay.spec.ts
e2e/sandbox.spec.ts
e2e/tsconfig.json
eslint.config.js
package.json
packages/agent/
packages/llm/
packages/sandbox/
playwright.config.ts
tools/capture-media.mjs
tools/check-private.mjs
tools/gh-bootstrap.json
tools/nginx.conf
tools/record-session.ts
tools/release-notes.mjs
tools/tsconfig.json
vitest.config.ts
docs/            the browser demo, served by GitHub Pages
```

## Limits

- Apps are single-page HTML, CSS and plain JavaScript. No npm packages, no bundler, no ES modules in the
  browser preview, no external URLs. The Node mode bundles with esbuild if you run the agent in Node.
- Replies are not streamed yet; a diff appears when the model has finished its reply.
- Files are rewritten whole. Fine for small apps, wasteful for long files (search/replace edits are next).
- `localStorage` inside the preview is in-memory and resets on every reload of the preview.
- Cost is an estimate from the prices you enter.
- Voice input depends on the browser's Web Speech API (Chrome, Edge, Safari).

See [ROADMAP.md](ROADMAP.md) for what comes next, [CONTRIBUTING.md](CONTRIBUTING.md) to work on it and
[SECURITY.md](SECURITY.md) for the threat model.

## Roadmap

What is planned next is in [ROADMAP.md](ROADMAP.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues and pull requests are welcome. Please keep changes small and run the tests before opening a PR; a bug report with a failing input is the most useful thing you can send me.

## License

MIT © Stanišić (stanisic-dev)

---

<p align="center">
  <a href="https://github.com/stanisic-dev"><img alt="stanisic-dev" src="docs/media/banner-mark.svg" width="28" height="28"></a><br>
  <sub>Part of the <a href="https://github.com/stanisic-dev"><b>stanisic-dev</b></a> portfolio · built by Stanišić in Belgrade · <a href="mailto:stanisic.dev@gmail.com">stanisic.dev@gmail.com</a></sub>
</p>
