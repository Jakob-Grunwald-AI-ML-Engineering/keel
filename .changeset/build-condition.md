---
"@keel-kit/dev-config": patch
---

The package layout says where the source condition goes in `tsconfig.build.json`: a package that imports
another workspace package switches it on there too, because the build program is type-checked before any
`dist` exists.
