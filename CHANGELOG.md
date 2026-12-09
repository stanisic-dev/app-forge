# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-09

### Added

- README with the hero clip, screenshots, quick start and limits.
- Milestones, issue and PR templates, CODEOWNERS and `tools/gh-bootstrap.json` for the project board.

### Changed

- All workspaces versioned 1.0.0.

## [0.9.0] - 2026-12-09

### Added

- Hero clip and screenshots recorded from the real UI with Playwright (`tools/capture-media.mjs`).

## [0.8.0] - 2026-12-09

### Added

- `docs/ARCHITECTURE.md` with a component and data-flow diagram.
- ADRs: event protocol, sandbox model, BYOK key handling, cancellation semantics, why not WebContainers, text action protocol, replay and demo modes.
- ROADMAP, CONTRIBUTING and SECURITY.

## [0.7.0] - 2026-12-09

### Added

- CI matrix (Node 20/22/24 on Linux, Node 22 on macOS and Windows), Playwright e2e job, privacy scan.
- GitHub Pages deployment of the web app; tag-driven release workflow with notes from this file.
- Dockerfile with `web` (nginx) and `proxy` targets, docker-compose.

## [0.6.0] - 2026-12-09

### Added

- `apps/server`: optional proxy that keeps a key server-side; off unless enabled, model allowlist, CORS, size and rate limits.
- `ProxyProvider` in `@app-forge/llm`.

## [0.5.0] - 2026-12-09

### Added

- Playwright suites: replay to identical files, pause/step/scrub, diff viewer, demo Stop and resume, interrupt, BYOK key isolation, sandbox escape probes, layout on desktop and phone.

### Fixed

- Generated forms did nothing in the preview: a sandboxed frame without `allow-forms` never dispatches `submit`. The frame now allows forms while `form-action 'none'` still blocks any real submission.

## [0.4.0] - 2026-12-09

### Added

- Web UI: text and voice prompt, plan timeline, activity log with inline diffs, file tree, CodeMirror diff and code views, live sandboxed preview with console bridge, Stop, interrupt-and-send, token and cost meter, dark and light themes, phone layout.
- Replay mode for recorded sessions; Demo mode that drives the real loop from the recording.
- Recording of a real session ("habit tracker with dark mode"), stopped mid-way and resumed.
- Optional pause between actions so a demo run can be stopped between two file writes.

## [0.3.0] - 2026-12-09

### Added

- `@app-forge/agent`: plan/edit/check/fix loop with iteration cap, retries, AbortSignal cancellation and `Session` for interrupt and resume.
- Text action protocol (`<plan>`, `<write>`, `<check/>`, `<finish>` …) and versioned event protocol with validation.

## [0.2.0] - 2026-12-09

### Added

- `@app-forge/sandbox`: virtual file system with limits, Myers line diff and unified patches, static checks (JS syntax, references, CSS braces, forbidden APIs), preview builder with an injected CSP and console bridge, optional Node mode with esbuild.

## [0.1.0] - 2026-12-09

### Added

- Monorepo scaffold with npm workspaces, shared TypeScript, ESLint and Prettier config.
- `@app-forge/llm`: provider interface, Anthropic and OpenAI-compatible adapters, deterministic `MockProvider`, `MemoryKey`, pricing helpers.

[1.0.0]: https://github.com/stanisic-dev/app-forge/compare/v0.9.0...v1.0.0
[0.9.0]: https://github.com/stanisic-dev/app-forge/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/stanisic-dev/app-forge/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/stanisic-dev/app-forge/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/stanisic-dev/app-forge/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/stanisic-dev/app-forge/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/stanisic-dev/app-forge/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/stanisic-dev/app-forge/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/stanisic-dev/app-forge/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/stanisic-dev/app-forge/releases/tag/v0.1.0
