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

| Built-in extractor                                        | Its default `renderer` |
| --------------------------------------------------------- | ---------------------- |
| [`source-code-model`](../extractors/source-code-model.md) | `archify`              |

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

The toolbar saves the diagram shown as a PNG.

## Start from this definition

<!-- generated: definition -->

```json
{
  "extractor": "source-code-model",
  "id": "source-code-model",
  "inputs": {
    "language": "java"
  },
  "renderer": "archify",
  "title": "Source code model"
}
```

<!-- end generated: definition -->

## Limitations

- The diagrams follow the host's locale: Traditional Chinese for `zh` locales,
  English otherwise.

## Related

- [`feature-slice`](feature-slice.md) lists the same model's flows as text.

## How it works

See the [package README](../../../packages/renderers/archify/README.md).
