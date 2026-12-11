# keel

A toolkit of small packages for building AI-centred web and phone apps: agent sessions, a themeable design
language with enforced primitives, chat and app shell, realtime data, an application server kit, and the tools
agents use to drive browsers and phones.

Status: **designed, not built.** The design is complete; the packages are built in waves, tracked in
[issues](../../issues).

## Where to start

| You want | Read |
|---|---|
| The map: rules, domains, build order, decisions | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| One package's design: purpose, public surface, dependencies, test kit | its domain document under [docs/design/](docs/design/) |
| Names, layers and dependencies as data | [docs/design/package-map.json](docs/design/package-map.json) |

## What is in it

| Domain | Provides |
|---|---|
| Toolkit platform | Presets, error model, shared seams, guards, CI gates |
| Agent runtime | One session contract with backends for Claude Code, the Agent SDK, Codex and the Messages API |
| Design foundation | Tokens, motion, icons, primitive contracts, themes, web and native renderers |
| Application surface | Chat state and chat UI, app shell, installable-app support |
| Realtime and data | Sequenced event log, Postgres and SQLite kits, file store, jobs |
| Application server kit | Auth, HTTP guards, environment contract, logging, push, mail |
| AI and automation | Question rules, approval gate, model budget, structured calls |
| Interaction drivers | One browser package, the `drive` command, iOS and Android drivers |

## How it is organised

- **Small packages, grouped in families.** Each package has one job and one owner for every concept it
  defines. Packages in a family share a version line, so a consumer follows a handful of versions, not one per
  package. An app installs only what it runs.
- **Layers.** `foundation < core < adapter < kit < surface`, with `tooling` beside them. Cores are
  platform-neutral; Node, browser and React Native bindings sit in adapters.
- **Injected seams and one kind of test kit.** Time, storage, transport and processes come in from outside.
  Whoever owns a seam ships its contract and its fakes, and every implementation passes the same cases.
- **Brand-free.** No project, client or personal names in code, schemas, defaults or fixtures. A leak guard
  enforces it.
- **A theme is one document** that defines a whole design language. Application code is assembled from
  primitives only, and tooling makes anything else a failing check.

## Stack

TypeScript, pnpm workspaces, Changesets. ESM packages with type declarations. Not set up yet; the first issue
does that.

## License

MIT. See [LICENSE](LICENSE).
