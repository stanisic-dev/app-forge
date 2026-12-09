# Security

## Model

- Generated code is untrusted and runs only in `<iframe sandbox="allow-scripts allow-forms" srcdoc>` with a CSP that blocks all network access, frames, form targets and `<base>`. See `docs/adr/0002-sandbox-iframe-srcdoc-csp.md`.
- Model output is untrusted text. It can write files inside a bounded virtual file system (40 files, 200 KB each, normalised paths, no `..`); there is no shell, no network tool and no `eval` in the host.
- Your API key stays in the tab's memory, is sent only to the provider host shown in the dialog and is never stored. See `docs/adr/0003-byok-key-handling.md`.
- The optional proxy is off by default and has a model allowlist, exact-origin CORS, body and token limits and a rate limit.

## Reporting

Please report vulnerabilities privately to **stanisic.dev@gmail.com** with steps to reproduce. I aim to answer within a few days. Sandbox escapes, key leaks and ways to make the preview reach the network are the most interesting reports.

Supported version: the latest `1.x` release.
