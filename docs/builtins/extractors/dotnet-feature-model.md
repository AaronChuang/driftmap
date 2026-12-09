# .NET feature model

A shortcut for [`feature-model`](feature-model.md) with only its `dotnet` group:
the inputs are that group's, written at the top level, and the join, parts and
output are the same.

<!-- generated: facts -->

- ID: `dotnet-feature-model`
- Extraction schema:
  [`architecture/v0`](../../reference/schemas/architecture.md)
- Drawn by default with: [`feature-slice`](../renderers/feature-slice.md)
- Needs `--trust`: When it runs ecosystem tools or repository code
  (`when-executing-tools`)
- Default timeout: 5 minutes (`execution.timeoutMs` 300000)
- Suggested when the repository has: `**/*.csproj`

<!-- end generated: facts -->

## When to use it

Use it for a repository whose features are all C#. `projections explore` fills
its inputs: every `.csproj` but test projects, every `*DbContext.cs` with its
nearest project, and every project with a `Program.cs` or `Startup.cs`.

## Options

<!-- generated: inputs -->

| Input           | Meaning                                                                  |
| --------------- | ------------------------------------------------------------------------ |
| `applications`  | Application projects whose DI containers resolve interface calls.        |
| `configuration` | Build configuration; default Release.                                    |
| `contexts`      | EF Core contexts, each {project, context}, whose columns are joined.     |
| `dotnet`        | The dotnet executable path, not a shell command; default dotnet on PATH. |
| `framework`     | Target framework.                                                        |
| `projects`      | C# projects whose code models are joined.                                |
| `runtime`       | Runtime identifier to build with.                                        |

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
    ],
    "timeoutMs": 300000
  },
  "extractor": "dotnet-feature-model",
  "id": "dotnet-feature-model",
  "inputs": {
    "projects": [
      "src/App/App.csproj"
    ]
  },
  "renderer": "feature-slice",
  "title": ".NET feature model"
}
```

<!-- end generated: definition -->

## Related

- [`feature-model`](feature-model.md), for more than one language.
- [`feature-slice`](../renderers/feature-slice.md) and
  [`archify`](../renderers/archify.md) draw it.

## How it works

See the
[package README](../../../packages/extractors/dotnet-feature-model/README.md).
