# Architecture

app-forge is four small packages and two apps. Each package has one job and no knowledge
of the UI; the UI only consumes the event stream.

```mermaid
flowchart LR
  subgraph browser[Browser tab]
    UI[apps/web<br/>prompt · voice · plan · files · diff · preview]
    S[Session<br/>packages/agent]
    A[runAgent loop<br/>plan → edit → check → fix]
    FS[(VirtualFS<br/>packages/sandbox)]
    CK[runChecks<br/>acorn · refs · CSS]
    PB[buildPreview<br/>inline + CSP]
    IF[[iframe srcdoc<br/>sandbox=allow-scripts allow-forms]]
    RP[ReplayPlayer]
  end
  subgraph llm[packages/llm]
    AN[AnthropicProvider]
    OA[OpenAIProvider]
    MK[MockProvider]
    PX[ProxyProvider]
  end
  SRV[apps/server<br/>optional proxy, off by default]
  API[(Provider API)]

  UI -- instruction / stop --> S --> A
  A -- chat(messages, signal) --> llm
  AN & OA --> API
  PX --> SRV --> API
  A -- write/read/list --> FS
  A -- run_check --> CK --> FS
  A -- AgentEvent stream --> UI
  RP -- recorded AgentEvents --> UI
  UI -- file snapshot --> PB --> IF
  IF -- postMessage console/errors --> UI
```

## Data flow of one run

1. The user types or dictates an instruction. `Session.send` stops a running run first
   (interrupt), then calls `runAgent` with the full history and the current file tree.
2. `runAgent` asks the provider for a reply. The reply is plain text with a few tags
   (`<plan>`, `<write path>`, `<check/>`, `<finish>`…), parsed by `parseActions`.
3. Each action is applied in order. Writes go to the `VirtualFS`; each change becomes a
   `file_diff` event with a unified patch and the full new text. `<check/>` runs the static
   checker and emits `check_result`. Results are sent back to the model as the next user turn.
4. `<finish>` is accepted only when the checks pass for the current files; otherwise the
   failure goes back to the model. The loop ends on `finished`, on the iteration cap, on
   an error, or on cancellation.
5. The UI folds events into state with a pure reducer (`apps/web/src/lib/store.ts`) and
   rebuilds the preview whenever a file changed.

## Packages

| Package            | Responsibility                                                                                                          | Depends on                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `packages/llm`     | `Provider` interface; Anthropic, OpenAI-compatible, proxy and mock adapters; `MemoryKey`; pricing                       | –                         |
| `packages/sandbox` | `VirtualFS`, Myers line diff and unified patches, static checks, preview builder and policy, optional Node/esbuild mode | acorn, esbuild (optional) |
| `packages/agent`   | The loop, the text action protocol, the event protocol, `Session`                                                       | llm, sandbox              |
| `apps/web`         | Vite + TypeScript UI, CodeMirror diff, replay player, voice input                                                       | all packages              |
| `apps/server`      | Optional proxy that holds a key server-side                                                                             | llm                       |

## Event protocol (v1)

Every event has `v`, `runId`, `seq` (monotonic per session) and `at` (ms since the session
started). Types: `run_start`, `iteration`, `plan`, `note`, `file_diff`, `file_read`,
`check_result`, `usage`, `done`, `error`. `done.reason` is `finished`, `cancelled` or
`max_iterations`. See [ADR 0001](adr/0001-event-protocol.md).

A recording is `{ format: "app-forge.recording", version: 1, title, model, prompts, events }`.
Replay plays the events; Demo rebuilds model replies from them and runs the real loop.

## Trust boundaries

- **Generated code** is untrusted. It only ever runs inside an opaque-origin iframe with a
  strict CSP ([ADR 0002](adr/0002-sandbox-iframe-srcdoc-csp.md)). The host page escapes
  every file it shows.
- **Model output** is untrusted text. It can only call the five actions above; paths are
  normalised and bounded; there is no shell and no network tool.
- **The user's key** lives in a `MemoryKey` in the tab and goes only to the chosen provider
  ([ADR 0003](adr/0003-byok-key-handling.md)).
