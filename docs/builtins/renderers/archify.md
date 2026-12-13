# Archify

This renderer draws a code model as architecture, class, sequence, ERD and
data-flow diagrams with [Archify](https://github.com/tt-a1i/archify)'s layout.
In a comparison, changed projects, types, members, tables and calls carry change
marks, and each diagram's list puts what changed first.

<!-- generated: facts -->

- Name: `archify`
- Draws: [`architecture/v0`](../../reference/schemas/architecture.md) with the
  `code-model/v0` vocabulary
- Comparison modes: Diff
- Package: `@githubnext/projections-renderer-archify`

<!-- end generated: facts -->

## When to use it

Use it to review a change by where it sits in the system: which projects and
namespaces it touches, how a type relates to the ones around it, and what an
entry point calls on its way to the database.

<!-- generated: extractors -->

| Built-in extractor                                              | Its default `renderer` |
| --------------------------------------------------------------- | ---------------------- |
| [`dotnet-feature-model`](../extractors/dotnet-feature-model.md) | `archify`              |
| [`feature-model`](../extractors/feature-model.md)               | `archify`              |
| [`source-code-model`](../extractors/source-code-model.md)       | `archify`              |

<!-- end generated: extractors -->

## What it draws

- **Architecture**: projects, then a project's namespaces, then a namespace's
  types, with lines counting the calls between them.
- **Class**: a type with its supertypes, the types it holds and the types it
  uses.
- **Sequence**: the calls from an entry point through types, outside services
  and the database, in order.
- **ERD**: the tables of a feature model and their relations.
- **Data flow**: which columns an entry point's data is written to.
- **Feature slices**: per entry point that reaches a change, its calls, the
  values it copies and the columns it writes.
- **Analysis**: dependency cycles between projects, namespaces, types and
  methods, written as paths; the longest and busiest methods; the largest and
  most coupled types and namespaces. A comparison lists what the change added
  first.

The toolbar saves the diagram shown as a PNG.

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
  "renderer": "archify",
  "title": ".NET feature model"
}
```

<!-- end generated: definition -->

## Limitations

- The diagrams follow the host's locale: Traditional Chinese for `zh` locales,
  English otherwise.

## How it works

See the [package README](../../../packages/renderers/archify/README.md).
