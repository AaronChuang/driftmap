# Feature model

This extractor joins one revision's code models, database columns and DI
implementations, across languages, into one model, so a flow can be followed
from an entry point through the implementations the container picks to the
columns it writes and the services it calls.

<!-- generated: facts -->

<!-- end generated: facts -->

## When to use it

Use it to review a change by the features it touches: which entry points reach
it and what data they write. For a repository with only C#, the shorter
[`dotnet-feature-model`](dotnet-feature-model.md) takes the same inputs at the
top level.

## What it reads

It runs no tools itself. Each language's inputs expand into parts, ordinary
built-in extractions ([`dotnet-code-model`](dotnet-code-model.md),
[`efcore-schema`](efcore-schema.md), [`dotnet-di`](dotnet-di.md),
[`typescript-code-model`](typescript-code-model.md)) that run first on the same
revision, each with its own cache entry. A part that fails is left out and named
in the extraction's metadata, so the rest still draws.

## Options

<!-- generated: inputs -->

<!-- end generated: inputs -->

## Start from this definition

<!-- generated: definition -->

<!-- end generated: definition -->

## Limitations

- Parts that build the project need `--trust`, as their own extractors do.
- An extraction with a failed part is approximate and isn't cached.

## Related

- [`feature-slice`](../renderers/feature-slice.md) and
  [`archify`](../renderers/archify.md) draw it.

## How it works

See the [package README](../../../packages/extractors/feature-model/README.md).
