# Milestones

Each milestone below maps to a GitHub milestone and each line to an issue. `tools/gh-bootstrap.json` holds the same data (labels, milestones, issues) in a form the GitHub API can take directly.

## M1 Foundations — done

Monorepo, provider layer and sandbox primitives.

- [x] Scaffold npm workspaces with shared TS, ESLint and Prettier — `area:ci`
- [x] Provider interface with Anthropic and OpenAI-compatible adapters — `area:llm`
- [x] Deterministic MockProvider for tests and the demo — `area:llm`
- [x] MemoryKey: keys that cannot be serialised — `area:llm`, `security`
- [x] Virtual file system with path normalisation and limits — `area:sandbox`, `security`
- [x] Myers line diff, unified patches and HTML diff rendering — `area:sandbox`
- [x] Static checks: JS syntax, references, CSS, forbidden APIs — `area:sandbox`
- [x] Preview builder with injected CSP and console bridge — `area:sandbox`, `security`

## M2 Agent loop — done

Plan, edit, check, fix with cancellation and events.

- [x] Text action protocol and parser — `area:agent`
- [x] Versioned event protocol with validation — `area:agent`
- [x] Loop with iteration cap, retries and finish gated on checks — `area:agent`
- [x] AbortSignal cancellation between whole actions — `area:agent`
- [x] Session: interrupt with a new instruction and resume — `area:agent`

## M3 Workspace UI — done

The web app people actually see.

- [x] Plan timeline and activity log — `area:web`
- [x] File tree and CodeMirror diff/code views — `area:web`
- [x] Live sandboxed preview with reload indicator and console — `area:web`, `security`
- [x] Stop button and interrupt-and-send — `area:web`
- [x] Voice input with the Web Speech API — `area:web`
- [x] Token and cost meter; dark and light themes; phone layout — `area:web`
- [x] BYOK dialog: key in memory only, host shown — `area:web`, `security`

## M4 Demo and quality — done

Replay, e2e, CI and release.

- [x] Record a real session with a stop and a resume — `area:agent`
- [x] Replay player with pause, step, scrub and speed — `area:web`
- [x] Demo mode driving the real loop from the recording — `area:web`
- [x] Playwright suites incl. sandbox escape probes — `area:ci`, `security`
- [x] Fix: generated forms ignored submit in the sandbox — `bug`, `area:sandbox`
- [x] CI matrix, Pages deploy, tag-driven releases, Docker — `area:ci`
- [x] Optional server-side key proxy, off by default — `area:server`, `security`
- [x] Architecture doc and ADRs — `area:docs`

## M5 Next — open

Streaming, patch edits, exports.

- [ ] Stream replies so diffs appear while a file is being written — `area:llm`, `area:agent`, `enhancement`
- [ ] Search/replace edits for long files — `area:agent`, `enhancement`
- [ ] Export the project as a zip — `area:web`, `enhancement`, `good first issue`
- [ ] Undo to any earlier event — `area:web`, `enhancement`
- [ ] Headless runtime check that feeds console errors back to the model — `area:sandbox`, `enhancement`
- [ ] Record a BYOK session in the browser and download it as a replay — `area:web`, `enhancement`
