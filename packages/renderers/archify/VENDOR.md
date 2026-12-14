# Vendored Archify

- Source: https://github.com/tt-a1i/archify
- Version: 3.3.5, commit `fb0725dfe2e5d9d43155c09e78d1cc6f4ab2ac0f`
- Licence: Apache-2.0 (`vendor/archify/LICENSE`, `NOTICE`; `LICENSE-MIT` and
  `THIRD_PARTY_NOTICES.md` as upstream)

## Files

The class, sequence, architecture, ERD and data-flow renderers and what they
import: `renderers/class`, `renderers/sequence/render-sequence.mjs`,
`renderers/erd` (without `README.md`), `renderers/dataflow` (without its command
line `render-dataflow.mjs` and `README.md`), `renderers/architecture` (without
its command line `render-architecture.mjs` and the `architecture-repairs.mjs`
only that uses), `renderers/shared/node-card-style.mjs`, `renderers/shared`,
`renderers/erd/grid.mjs`, `renderers/architecture/routing*.mjs`, `explainer`,
`scripts/check-render-output.mjs`, `story/vendor/html-parser.mjs`, `locales`
(without `README.md`, which links to authoring references not vendored), and
`viewer/css/14-canvas.css` (the diagram's classes).

## Changes

- `renderers/class/render-class.mjs`: `compileClass` is exported; the
  command-line block at the end and the imports only it used (`node:path`,
  `node:url`, `../shared/cli.mjs`, `sameEntry`) are removed; a member with
  `dimmed: true` is drawn at 40% opacity (the renderer dims members nothing
  uses).
- `renderers/class/render-class.d.mts`: added, the types of `compileClass`.
- `renderers/sequence/render-sequence.mjs`: the command-line block at the end
  and the imports only it used (`node:path`, `node:url`, `sameEntry`) are
  removed.
- `renderers/sequence/render-sequence.d.mts`: added, the types of
  `renderSequence`.
- `renderers/architecture/architecture-compiler.d.mts`: added, the types of
  `compileArchitecture`.
- `renderers/erd/render-erd.mjs`: `compileErd` is exported; the command-line
  block at the end and the imports only it used (`node:path`, `node:url`,
  `../shared/cli.mjs`, `sameEntry`) are removed.
- `renderers/erd/render-erd.d.mts`: added, the types of `compileErd`.
- `renderers/dataflow/dataflow-compiler.d.mts`: added, the types of
  `compileDataflow`.
- `renderers/dataflow/dataflow-svg.mjs`: a stage's heading is fitted from 10
  down to 8, the sizes of the card names under it, rather than 9 down to 7,
  which read at about 7px at the view's readable scale.

Each modified file starts with a comment saying so. Every other file is as
Archify ships it: `.oxfmtrc.json` leaves `vendor/` unformatted, so a format run
doesn't rewrite it.

## Style warnings

The renderer build's style check warns about `viewer/css/14-canvas.css`: its
hard-coded colors (rules for Archify's own page presets and brand marks, which
never match here) and `!important` (its change marks, which do). The file is
kept as upstream ships it, so the warnings are expected.

## Updating

Copy the same files from the new release, apply the changes above again, update
the version and commit here, and run
`npm test --workspace @githubnext/projections-renderer-archify`.
