# Source code model

This extractor records a project's own types and members and how they use each
other, read from its sources with tree-sitter: calls, reads, writes and
assignments, the web actions and listeners flows start from, and the HTTP
requests, SQL statements and entity writes that leave the process. Compared
across a pull request, it shows which types and members changed and which calls
and data paths they gained or lost.

<!-- generated: facts -->

- ID: `source-code-model`
- Extraction schema:
  [`architecture/v0`](../../reference/schemas/architecture.md)
- Drawn by default with: [`archify`](../renderers/archify.md)
- Needs `--trust`: No (`none`)
- Default timeout: 30 seconds (`execution.timeoutMs` 30000)
- Never suggested by `projections explore`: add it yourself

<!-- end generated: facts -->

## When to use it

Use it for the class, sequence and architecture diagrams of a language without a
compiler-based code model: Java and Kotlin, read together so calls between them
resolve, with Spring's controllers, repositories and HTTP clients; and Python,
with FastAPI's routes and dependencies, SQLAlchemy and SQLModel, `requests` and
`httpx`; and Go, with net/http, chi and Gin routes, `database/sql`, sqlx and
GORM. It needs no JDK, Python or Go and runs nothing of the project's, so it
needs no trust. For C# use [`dotnet-code-model`](dotnet-code-model.md), and for
Angular [`typescript-code-model`](typescript-code-model.md).

## What it reads

The sources of `language` under `root`, without tests. Names resolve by the
language's own rules as far as the sources say: imports, packages, nested types,
and the declared types of fields, parameters, locals and own methods' returns. A
call whose receiver's type isn't written down is left unlinked rather than
guessed.

## Options

<!-- generated: inputs -->

| Input      | Meaning                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| `language` | The language to read: java or kotlin (either reads both, so calls between them resolve), python or go. |
| `root`     | The directory whose sources are read, relative to the repository (default: the whole repository).      |

<!-- end generated: inputs -->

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

- Resolution follows declared types, not a compiler: generic type arguments,
  lambdas' parameters and values returned by package code don't type a receiver.
- Only the HTTP clients, data access APIs and annotations its README lists are
  recognized.

## Related

- [`archify`](../renderers/archify.md) draws it.
- [`jpa-schema`](jpa-schema.md) and [`spring-di`](spring-di.md) read the same
  Java projects' database and container.

## How it works

See the
[package README](../../../packages/extractors/source-code-model/README.md).
