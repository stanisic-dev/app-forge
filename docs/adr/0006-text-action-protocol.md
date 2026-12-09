# ADR 0006: A text action protocol instead of native tool calling

- Status: accepted
- Date: 2026-12-09

## Context

The agent needs five actions: write, read, list, check, finish (plus plan and step). Native
tool calling differs between providers, is missing on many OpenAI-compatible endpoints and
local models, and asks the model to put whole files inside JSON strings, where every quote
and newline has to be escaped.

## Decision

Replies are plain text with a handful of tags: `<plan>`, `<write path="…">raw file</write>`,
`<delete/>`, `<read/>`, `<list/>`, `<step/>`, `<check/>`, `<finish>`. Text outside tags is the
agent's note to the user. `parseActions` is a small, tested scanner: file bodies are taken
verbatim up to the closing tag (one wrapping code fence is removed), unclosed tags at the
end of a cut-off reply become an explicit error sent back to the model.

## Consequences

- One code path for every provider, including the mock and the proxy. The recorded session
  used an OpenAI-compatible endpoint with no tool support at all.
- File content is never escaped, which removed a whole class of broken writes.
- A file that literally contains `</write>` cannot be written. That has not come up for
  generated apps; a CDATA-style escape would be the fix.
- The protocol is documented in the system prompt and in tests, not in a JSON schema.
