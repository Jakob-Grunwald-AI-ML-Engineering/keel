---
"@keel-kit/cron": minor
---

First release of cron: pure five-field cron in an explicit IANA zone. `parseCron` returns typed
failures; `nextAfter`, `latestSlot` and `slotsBetween` compute slots across daylight-saving gaps and
overlaps; `slotKey` names one slot for idempotent inserts.

An item that is not a plain decimal number, such as `0x1` or `1e1`, is refused as `syntax`;
`unsupported` is kept for the named features (`@` shortcuts, month and day names, `L`, `W`, `#`, `?`)
and wrapping ranges. The README gains a ticker-loop recipe over `every` from `@keel-kit/base`.
