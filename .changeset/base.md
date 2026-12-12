---
"@keel-kit/base": minor
---

First release of base: the injected primitives every keel package takes instead of globals. Clock,
every, Random, IdSource, BackoffPolicy with backoffDelay, KeyedLane, Limiter, sleep and withTimeout,
the fetch, WebSocket and EventSource seams with systemWebSocket (the platform WebSocket, ending a
connection that fails before it opens with error and one close 1006 on every supported Node), `./pool` ResourcePool,
`./paths` keelPaths, and the only fakes of these seams under `./testing/<seam>`, each held to the
same contract as the real thing.
