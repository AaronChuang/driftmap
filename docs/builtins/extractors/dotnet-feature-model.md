# .NET feature model

A shortcut for [`feature-model`](feature-model.md) with only its `dotnet` group:
the inputs are that group's, written at the top level, and the join, parts and
output are the same.

<!-- generated: facts -->

<!-- end generated: facts -->

## When to use it

Use it for a repository whose features are all C#. `projections explore` fills
its inputs: every `.csproj` but test projects, every `*DbContext.cs` with its
nearest project, and every project with a `Program.cs` or `Startup.cs`.

## Options

<!-- generated: inputs -->

<!-- end generated: inputs -->

## Start from this definition

<!-- generated: definition -->

<!-- end generated: definition -->

## Related

- [`feature-model`](feature-model.md), for more than one language.
- [`feature-slice`](../renderers/feature-slice.md) and
  [`archify`](../renderers/archify.md) draw it.

## How it works

See the
[package README](../../../packages/extractors/dotnet-feature-model/README.md).
