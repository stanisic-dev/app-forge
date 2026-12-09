# Roadmap

## Done (1.0)

- Agent loop: plan → edit → check → fix, iteration cap, retries with back-off, AbortSignal cancellation.
- Text action protocol that works with any chat endpoint, with or without tool calling.
- Versioned event protocol, recordings, replay with pause/step/scrub/speed.
- In-browser sandbox: virtual FS, Myers diffs, static checks, opaque-origin preview with a strict CSP.
- UI: text and voice input, plan timeline, activity log, file tree, CodeMirror diff, live preview, console bridge, Stop and interrupt, token and cost meter, dark and light.
- Anthropic and OpenAI-compatible adapters with keys held in memory only; optional server-side proxy.
- Unit, integration and Playwright e2e suites in CI; tag-driven releases; Docker images.

## Next

- Streaming replies, so diffs appear while the model is still writing a file.
- Patch-style edits (`<replace>` with search/replace blocks) for long files, so a one-line fix does not resend the whole file.
- Export the project as a zip and "open in a new tab" for the finished app.
- Undo to any earlier event (the reducer already supports re-applying a prefix).
- A runtime check: load the preview headlessly after each write and feed console errors back to the model.

## Later

- Multi-page apps and a module graph through the Node/esbuild mode in a worker.
- Revisit WebContainers if larger apps become a goal (see ADR 0005).
- Shareable recordings: record a BYOK session in the browser and download it as a replay file.
- Local models through an OpenAI-compatible endpoint, with a small-model prompt variant.
