# TypeScript code model

This extractor records a TypeScript program's own classes, interfaces, enums and
members, and how they use each other: calls, reads, writes, assignments, HTTP
requests through Angular's `HttpClient` and `fetch`, and the Angular template
events and lifecycle hooks that start a flow.

<!-- generated: facts -->

- ID: `typescript-code-model`
- Extraction schema:
  [`architecture/v0`](../../reference/schemas/architecture.md)
- Drawn by default with: [`architecture`](../renderers/graph.md)
- Needs `--trust`: No (`none`)
- Default timeout: 3 minutes (`execution.timeoutMs` 180000)
- Never suggested by `projections explore`: add it yourself

<!-- end generated: facts -->

## When to use it

Use it for the front end of a feature model, so a flow can start at a page's
button and follow its HTTP request into the server's code model: Angular
components and services, React components, and Vue components (`.vue` files'
scripts and templates). For a package's exported API alone, use
[`typescript-public-api`](typescript-public-api.md).

## What it reads

The program a `tsconfig` describes (an Angular application's
`tsconfig.app.json`), with the repository's own `typescript` package and
Node.js. It runs nothing of the project's. Spec and test files and
`node_modules` are left out.

## Options

<!-- generated: inputs -->

| Input      | Meaning                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------ |
| `tsconfig` | The tsconfig whose program is modeled, such as an Angular application's tsconfig.app.json. |

<!-- end generated: inputs -->

## Start from this definition

<!-- generated: definition -->

```json
{
  "execution": {
    "timeoutMs": 180000
  },
  "extractor": "typescript-code-model",
  "id": "typescript-code-model",
  "inputs": {
    "tsconfig": "tsconfig.app.json"
  },
  "renderer": "architecture",
  "title": "TypeScript code model"
}
```

<!-- end generated: definition -->

## Limitations

- Types from packages resolve only when the project's packages are installed.
- An address the compiler can't work out shows as `{expression}`.

## Related

- [`feature-model`](feature-model.md) joins it with the server's models.
- [`archify`](../renderers/archify.md) draws it.

## How it works

See the
[package README](../../../packages/extractors/typescript-code-model/README.md).
