# Contributing

Thanks for taking a look. The project is small on purpose; changes that keep it that way are the easiest to merge.

## Setup

```bash
npm ci
npx playwright install chromium   # once, for the e2e suite
npm run dev                       # http://localhost:5173
```

## Before you open a PR

```bash
npm run verify
```

That runs, in order: type checks for every workspace, ESLint, Prettier, unit and integration tests with coverage thresholds, the production build, the Playwright e2e suite and a scan for secrets or private hosts. CI runs the same steps on Node 20, 22 and 24.

## Ground rules

- **Packages stay independent of the UI.** `packages/*` never import from `apps/*`. The UI only consumes `AgentEvent`s.
- **Protocol changes are versioned.** A breaking change to `AgentEvent` bumps `PROTOCOL_VERSION`, comes with an ADR update and keeps old recordings loadable or migrates them.
- **The sandbox only gets stricter.** Any change to `PREVIEW_SANDBOX` or `PREVIEW_CSP` needs a new case in `e2e/sandbox.spec.ts`.
- **No native dialogs.** `alert`, `confirm` and `prompt` are lint errors; use `openModal` and `toast`.
- **Tests with the change.** Agent behaviour is tested with `MockProvider`; UI behaviour with the pure store or Playwright.
- **Keys never touch storage or logs.** Wrap them in `MemoryKey` at the edge.

## Commits and releases

Conventional commits (`feat(agent): …`, `fix(sandbox): …`, `docs: …`). Releases are tags `vX.Y.Z`; the release workflow builds the app and publishes the matching `CHANGELOG.md` section.

## Re-recording the demo

```bash
APP_FORGE_BASE_URL=https://your-endpoint/v1 APP_FORGE_MODEL=your-model APP_FORGE_API_KEY=... \
  npx tsx tools/record-session.ts apps/web/public/replays/habit-tracker.json
```

The URL and key come from the environment and are not stored in the recording. The script caps the run at 30 model calls.
