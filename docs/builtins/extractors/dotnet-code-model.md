# .NET code model

This extractor records a C# project's own types and members and how they use
each other: calls, reads, writes, assignments, the raw SQL a member runs, and
the outside services it reaches. Compared across a pull request, it shows which
types and members changed and which calls and data paths they gained or lost.

<!-- generated: facts -->

- ID: `dotnet-code-model`
- Extraction schema:
  [`architecture/v0`](../../reference/schemas/architecture.md)
- Drawn by default with: [`architecture`](../renderers/graph.md)
- Needs `--trust`: When it runs ecosystem tools or repository code
  (`when-executing-tools`)
- Default timeout: 5 minutes (`execution.timeoutMs` 300000)
- Suggested when the repository has: `**/*.csproj`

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

| Input           | Meaning                                                                  |
| --------------- | ------------------------------------------------------------------------ |
| `configuration` | Build configuration; default Release.                                    |
| `dotnet`        | The dotnet executable path, not a shell command; default dotnet on PATH. |
| `framework`     | Target framework.                                                        |
| `project`       | Project path to compile.                                                 |
| `runtime`       | Runtime identifier to build with; default the project's own.             |
| `snapshot`      | Pre-exported code model.                                                 |

<!-- end generated: inputs -->

## Start from this definition

<!-- generated: definition -->

```json
{
  "execution": {
    "environment": [
      "HOME",
      "USERPROFILE",
      "DOTNET_ROOT",
      "NUGET_PACKAGES"
    ]
  },
  "extractor": "dotnet-code-model",
  "id": "dotnet-code-model",
  "inputs": {
    "project": "src/App/App.csproj"
  },
  "renderer": "architecture",
  "title": ".NET code model"
}
```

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
