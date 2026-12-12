---
"@keel-kit/contract-kit": minor
"@keel-kit/result": minor
---

First release of the foundation packages. contract-kit is the one conformance-kit form: a contract of
named cases, run against any implementation under Vitest or node:test. result is the error model:
`Result`, failure sets declared once with zod payloads, a wire form that never carries a cause,
`InvariantError` for bugs, and `./http` `ErrorBody` as the one HTTP error envelope. `./invariant` exports
`InvariantError`, `isInvariantError`, `invariant` and `assertNever` without importing zod, for packages whose
code must not load it.
