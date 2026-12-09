# .NET code model

This extractor records a C# project's own types and members and how they use
each other: calls, reads, writes, assignments, the raw SQL a member runs, and
the outside services it reaches. Compared across a pull request, it shows which
types and members changed and which calls and data paths they gained or lost.

<!-- generated: facts -->

<!-- end generated: facts -->

## When to use it

Use it for the class and sequence diagrams of a C# codebase, or as one part of a
[`feature-model`](feature-model.md) that follows a flow from an entry point to
the columns it writes. For a project's public surface alone, use
[`dotnet-public-api`](dotnet-public-api.md).

## What it reads

The same replayed compilation as `dotnet-public-api`: the project's build
reports its compiler arguments, and the .NET helper replays them with the SDK's
Roslyn. Nothing of the project is loaded or run. Only the project's own source
counts; types of the projects it references are kept as stubs, so models of
several projects join.

## Options

<!-- generated: inputs -->

<!-- end generated: inputs -->

## Start from this definition

<!-- generated: definition -->

<!-- end generated: definition -->

## Limitations

- Generated sources (source generators, Razor views) are left out.
- The tables a SQL statement touches are read from its text, not checked against
  the database.

## Related

- [`feature-model`](feature-model.md) and
  [`dotnet-feature-model`](dotnet-feature-model.md) join it with database
  columns and DI.
- [`archify`](../renderers/archify.md) draws it.

## How it works

See the
[package README](../../../packages/extractors/dotnet-code-model/README.md).
