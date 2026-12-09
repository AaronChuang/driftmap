# Feature slice

This renderer lists a feature model as slices: in a comparison, each entry point
that reaches a change, the calls from it to that change, the data copied on the
way, and the columns and outside services it writes and calls.

<!-- generated: facts -->

<!-- end generated: facts -->

## When to use it

Use it to read a change by the features it affects, entry point by entry point,
when a diagram would be too dense.

<!-- generated: extractors -->

<!-- end generated: extractors -->

## What it draws

Three columns for the chosen entry point: the flow of calls, the data mapping
between members, and the database writes, raw SQL and outside calls. A selected
method shows its code, as a line diff in a comparison.

## Start from this definition

<!-- generated: definition -->

<!-- end generated: definition -->

## Related

- [`archify`](archify.md) draws the same model as diagrams.

## How it works

See the [package README](../../../packages/renderers/feature-slice/README.md).
