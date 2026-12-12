---
"@keel-kit/tokens": minor
---

First release: colour maths (OKLCH, WCAG contrast, compositing, OKLab distance, legibility), 12-step ramps
in OKLCH and cubehelix on one lightness curve per mode, categorical series, the closed token vocabulary,
`resolveTokens` with one contrast-floor table, pinnable colours and scrim opacity, and washes and raised
grounds that follow a pinned page ground and stay visibly off it, black and white included, a seeds schema
that accepts either-case hex, stores it lowercase and converts to JSON Schema, and the CSS-variable and
native projections from one resolved value. Bugs throw `InvariantError` from `@keel-kit/result`.
