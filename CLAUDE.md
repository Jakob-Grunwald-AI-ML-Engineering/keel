# keel

A toolkit of small packages for AI-centred web and phone apps. Designed, not built. Start with
`docs/ARCHITECTURE.md`, then the domain document under `docs/design/` for the package you work on.
`docs/design/package-map.json` is the source of truth for names, layers, dependencies and build waves. Work is
tracked in GitHub Issues and the project board.

## This repository is public

Everything committed here, and every issue, PR and commit message, is published.

- Brand-free everywhere, documents included: no names of other people or organisations, and products named only
  where keel itself uses them.
- No personal names, absolute local paths, hostnames, device identifiers or account names.
- Lineage in the design documents names the source project of each lesson.
- When unsure whether something may be named, leave it out and ask.

## Building a package

- Build from its section in the domain document: public surface, dependencies, seams, conformance kit.
  Change the document in the same PR when the design changes.
- One owner per fact. Before defining a type, seam or helper, find its owner in the package map and import it.
- The owner of a seam ships its contract and fakes under `./testing`. Tests stay small and sit on contracts.
- Packages are brand-free: projects pass names in.
- When a package replaces code in a source project, plan that project's switch in the same issue.

## Stack

TypeScript, pnpm workspaces, Changesets. Not set up yet.
