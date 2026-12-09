# Archify

This renderer draws a code model as architecture, class, sequence, ERD and
data-flow diagrams with [Archify](https://github.com/tt-a1i/archify)'s layout.
In a comparison, changed projects, types, members, tables and calls carry change
marks, and each diagram's list puts what changed first.

<!-- generated: facts -->

<!-- end generated: facts -->

## When to use it

Use it to review a change by where it sits in the system: which projects and
namespaces it touches, how a type relates to the ones around it, and what an
entry point calls on its way to the database.

<!-- generated: extractors -->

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

<!-- end generated: definition -->

## Limitations

- The diagrams follow the host's locale: Traditional Chinese for `zh` locales,
  English otherwise.

## Related

- [`feature-slice`](feature-slice.md) lists the same model's flows as text.

## How it works

See the [package README](../../../packages/renderers/archify/README.md).
