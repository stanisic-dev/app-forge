# ADR 0005: No WebContainers (and no in-browser Node) for the preview

- Status: accepted
- Date: 2026-12-09

## Context

WebContainers and similar projects run a Node.js environment in the browser, which would
allow `npm install`, bundlers and dev servers for the generated app.

## Decision

The preview stays a single sandboxed `srcdoc` document built from plain HTML, CSS and JS.
An optional Node mode (`@app-forge/sandbox/node`) writes the tree to a temp dir and bundles
with esbuild for people who run the agent in Node.

## Reasons

- **Hosting.** WebContainers need cross-origin isolation headers (COOP/COEP). GitHub Pages
  cannot set them, and the replay demo has to run there.
- **Licensing and size.** The runtime is a commercial product with its own terms, and a
  multi-megabyte download for a demo that builds a habit tracker.
- **Attack surface.** A package manager in the loop means the model can pull arbitrary code
  from the registry. The current model can only write files I can read in a diff.
- **Speed.** Rebuilding a `srcdoc` takes milliseconds; the preview reloads on every write.
- **Scope.** Small single-page apps do not need a build step. The checker and the system
  prompt keep the model inside that scope.

## Consequences

- No frameworks that need a bundler in the browser preview, no npm packages, no ES module
  graph. Node mode covers module bundling when it is needed.
- If larger apps become a goal, this ADR is the one to revisit (see ROADMAP "later").
