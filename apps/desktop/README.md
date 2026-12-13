---
description: "Driftmap's desktop app: the Projections viewer for a repository chosen on screen, with the CLI bundled"
---

# Driftmap desktop app

A [Tauri](https://tauri.app) app that bundles the `projections` CLI as a
sidecar. Opening a repository:

1. asks once whether to trust it, since extracting builds its projects with
   their own toolchains;
2. when it defines no projections, writes Driftmap's own to `.projections/`
   (architecture diagrams and feature slices of one feature model, from its C#
   projects, TypeScript programs, Maven and Gradle projects, Python projects and
   Go modules) and adds `.projections/` to the repository's `info/exclude`;
3. starts `projections view --trust` in it and shows the repository on
   Driftmap's own page, which reaches the viewer server through the app and
   draws the diagrams with no viewer frame around them
   (packages/renderers/archify/driftmap). **File → Show on the Viewer's Page**
   shows the viewer's own page instead.

**File → Open Repository…** (Cmd/Ctrl+O) opens another; **File → Start Page**
returns to the list of recent ones.

**Language** switches the app, the viewer and its diagrams between Traditional
Chinese and English; the app starts in the system's language until one is
chosen. The diagram toolbar's **Save PNG** saves the diagram shown where you
choose.

## Build

From the repository's root, build the CLI, then the app:

```bash
npm install && npm run build
cd apps/desktop
npm install
npm run build   # or npm run dev
```

`npm run build` copies the CLI to `src-tauri/binaries/` (`npm run sidecar`) and
bundles the app into `src-tauri/target/release/bundle/`: a `.dmg` on macOS, an
NSIS installer on Windows.

The app's own `npm run build` and `npm run dev` copy the CLI already built; they
don't build it. After changing an extractor or renderer, run `npm run build`
from the repository's root again first, or the app keeps the old CLI.

The app is unsigned. On macOS, open it once, then allow it in System Settings →
Privacy & Security → Open Anyway (or run
`xattr -dr com.apple.quarantine /Applications/Driftmap.app`); on Windows, choose
More info → Run anyway in the SmartScreen prompt.

## Release

The **Driftmap desktop** workflow (`.github/workflows/driftmap-desktop.yml`, run
by hand) builds the macOS and Windows installers; given a version, it publishes
them as a prerelease tagged `driftmap-v<version>`.
