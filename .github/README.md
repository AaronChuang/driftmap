# Driftmap

English | [繁體中文](README.zh-TW.md)

> Review code changes through architecture diagrams

As agents become commonplace, code changes faster and in larger volumes, and
reading it line by line no longer shows what the system has become. Besides
asking agents to read a project for us, we need tools that keep up: a high-level
picture of a project's architecture and of each change, so we can easily see
whether an agent has drifted off course. That is what Driftmap is for. It draws
a project as architecture, class, sequence, ER and data-flow diagrams, compares
any two branches, tags or commits or your uncommitted changes, and marks on the
diagrams what was added, modified or removed. An analysis tab points out where
the code has grown tangled: dependency cycles, long methods and tightly coupled
types and namespaces.

Driftmap is an **unofficial fork** of
[GitHub Next's Projections](https://github.com/githubnext/projections). It is
not affiliated with or endorsed by GitHub or GitHub Next. Projections is a
research prototype, and Driftmap is at an early stage too.

## What it's built on

Driftmap combines two open-source projects:

| Project                                                                | Version                   | License                     | Role in Driftmap                                                                                                  |
| ---------------------------------------------------------------------- | ------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Projections](https://github.com/githubnext/projections) (GitHub Next) | 0.6.0+ (`main`, 2cfb309f) | MIT                         | The framework: the runtime that extracts from code, the engine that compares two versions, the viewer and the CLI |
| [Archify](https://github.com/tt-a1i/archify) (tt-a1i)                  | 3.3.5 (fb0725d)           | Apache-2.0 (some files MIT) | The drawing: layout and rendering of class, sequence, architecture, ER and data-flow diagrams                     |

Projections decides what to extract from the code and what differs between two
versions; Archify decides how to draw it as a diagram people can read. The two
were unrelated, and Driftmap connects them:

- **Extracting what the diagrams need**: code-model extractors (C#, TypeScript,
  Java and Kotlin, Python, Go) gather a project's types, members, calls and data
  access into one code model, in a format Driftmap defines (`code-model/v0`), so
  Projections can compare the models of two versions.
- **Feeding Archify**: a Projections renderer turns the code model and its
  comparison into the input of each Archify diagram, marks what was added,
  modified or removed, and adjusts crowded diagrams (shortening long labels,
  expanding tables with many columns).
- **Changing Archify as little as possible**: three files are modified (drawing
  functions that only the command line used are exported, and the command-line
  entry points removed), and type declarations are added; everything else is
  kept as is. Each change is listed in
  [VENDOR.md](../packages/renderers/archify/VENDOR.md).
- **Completing the review flow**: the desktop app opens a repository on a page
  of Driftmap's own, which asks Projections' viewer server to extract and
  compare, so choosing what to compare, moving between diagrams (with a way
  back) and reading the code all happen on one page.

## What Driftmap adds

Projections provides the framework to extract, compare and present; on top of
it, Driftmap adds a set of projections aimed at understanding architecture:

- **Diagrams in tabs**: one code model can be shown as architecture, class,
  sequence, ER and data-flow diagrams, feature slices and an analysis; in a
  comparison, a change summary comes first. Every tab follows one scope (all
  projects, a project or a namespace), chosen in the tree or the bar above.
  Clicking a type or member shows its source and how it changed, and you can
  always go back.
- **Code-model extraction**: types, members, call order, reads and writes, ORM
  writes, SQL and outgoing HTTP requests. C# and TypeScript are read with their
  compilers' own analysis (Roslyn, the TypeScript compiler); Java, Kotlin,
  Python and Go are read from their sources with tree-sitter, so they need no
  toolchain installed. Several projects and DbContexts are joined into one
  model.
- **Entry points per framework**: web actions with their full routes (ASP.NET
  Core, Spring, FastAPI, Gin, chi, net/http), background jobs, and front-end
  entries (Angular templates, React events and effects, Vue templates and
  `setup`), so a sequence diagram starts where a request or a click does.
- **Feature slices**: from an entry point (an API or a background job), follow
  the calls and the data down to the table columns that get written.
- **Analysis**: dependency cycles between projects, namespaces, types and
  methods, each written as a path (`A ⇒ B ⇒ C ⇒ A`) with the type relationships
  behind every step; navigations between entities (such as EF Core's) are listed
  apart. The longest and busiest methods, the largest and most coupled types,
  and each namespace's coupling and instability. In a comparison it starts with
  what the change did: cycles added, changed or resolved, methods that grew, and
  namespace dependencies added or removed.
- **Finding your way**: ⌘K jumps to a type, entry, table or namespace by name; a
  picked type's relationships are listed under the diagram, and clicking one
  frames it on the diagram before moving there.
- **Comparing any two revisions**: choose branches, tags or commits, compared
  from their merge base by default, or your uncommitted changes.
- **Quicker re-extraction**: each language's extraction is cached by the files
  it reads, so editing only the front end reuses the C# extraction and the other
  way round. The status bar says how long the last extraction took, part by
  part.

Supported today:

| Language     | Frameworks and libraries read                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| C#           | ASP.NET Core, Entity Framework Core (including contexts made through `IDbContextFactory`, as Hot Chocolate does), dependency injection |
| TypeScript   | Angular, React, Vue (`<script setup>`), `fetch`, axios, HttpClient                                                                     |
| Java, Kotlin | Spring (MVC, Data JPA, JDBC, RestTemplate, WebClient, Feign)                                                                           |
| Python       | FastAPI, SQLAlchemy, SQLModel, requests, httpx, Celery tasks                                                                           |
| Go           | net/http, chi, Gin, database/sql, sqlx, GORM                                                                                           |

The app and its diagrams are in English or Traditional Chinese (**Language**
menu).

## Desktop app

Download the installer from
[Releases](https://github.com/AaronChuang/driftmap/releases): a `.dmg` for macOS
on Apple Silicon (M1 or later), an `.exe` installer for Windows x64. Open it,
choose a repository, and Driftmap finds its projects and draws them. The menu
can switch to Projections' own viewer page instead.

The app is not signed yet:

- **macOS**: open it once, then allow it in System Settings → Privacy & Security
  → Open Anyway (or run
  `xattr -dr com.apple.quarantine /Applications/Driftmap.app`).
- **Windows**: choose More info → Run anyway when SmartScreen warns.

What a repository needs:

- Java, Kotlin, Python and Go: nothing.
- C#: the .NET 8 SDK.
- TypeScript, Angular, React, Vue: Node.js, and the project's own packages
  installed (`npm install`, or the project's package manager) before opening it.
  TypeScript 5 or 6.

## Build from source

Requirements:

- Node.js 26.12.1 or later
- Rust 1.97.1 (`rust-toolchain.toml` has rustup install it)
- .NET 8 SDK, to analyze C# projects

```bash
git clone https://github.com/AaronChuang/driftmap.git
cd driftmap
npm install
npm run build
# The CLI is packages/cli/dist/projections
cd /path/to/your-repo
/path/to/driftmap/packages/cli/dist/projections view
```

To build the desktop app as well, see
[apps/desktop/README.md](../apps/desktop/README.md).

## Documentation

The command is still upstream's `projections`. The root [README](../README.md)
and the [docs](../docs/README.md) describe upstream Projections' design and
usage; for what Driftmap adds, this document is the reference.

## Syncing with upstream

`main` mirrors upstream; `driftmap` merges it in on a branch of its own, so the
history already pushed is never rewritten.

```bash
git fetch upstream --tags
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout -b sync/upstream driftmap
git merge main          # resolve the conflicts, then run the checks
git commit
git checkout driftmap && git merge --ff-only sync/upstream
git push origin driftmap
```

Upstream changes extractors' IDs from time to time, so re-extract both sides of
a comparison that crosses a sync.

## License

Projections is under the MIT License, Copyright (c) GitHub, Inc. (see
[LICENSE](../LICENSE)).

`packages/renderers/archify/vendor/archify` is
[Archify](https://github.com/tt-a1i/archify) 3.3.5, vendored, under the Apache
License 2.0 (some files MIT), Copyright (c) 2026 tt-a1i (Archify) and (c) 2025
Cocoon AI. See its
[LICENSE](../packages/renderers/archify/vendor/archify/LICENSE),
[LICENSE-MIT](../packages/renderers/archify/vendor/archify/LICENSE-MIT) and
[NOTICE](../packages/renderers/archify/vendor/archify/NOTICE); the changes made
to it are listed in [VENDOR.md](../packages/renderers/archify/VENDOR.md).
