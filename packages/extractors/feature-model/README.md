---
description: "Code models, database columns and DI implementations of each language joined (feature-model)"
---

# Feature model — `feature-model`

One revision's features joined into one `architecture/v0` model with the
[`code-model/v0`](../../../docs/models/code-model.md) vocabulary, so a flow can
be followed from an entry point, through the implementations a DI container
picks, to the columns it writes and the services it calls. The
[`archify`](../../renderers/archify/README.md) renderer presents it, its feature
slices among its diagrams.

It runs no tools itself. Each language's inputs are a group that expands into
parts, ordinary built-in extractions the runner runs first on the same revision,
each with the definition's timeout, granted environment variables and its own
cache entry. A part's name is its language and its name within the language
(`dotnet-code-1`).

```json
{
  "id": "features",
  "extractor": "feature-model",
  "renderer": "archify",
  "inputs": {
    "dotnet": {
      "projects": ["src/Web/Web.csproj", "src/Common/Common.csproj"],
      "contexts": [{"project": "src/Web/Web.csproj", "context": "AppDbContext"}],
      "applications": ["src/Web/Web.csproj"]
    },
    "typescript": {
      "projects": ["src/Web/ClientApp/tsconfig.app.json"]
    }
  }
}
```

## `dotnet`

| Input                             | Part                | Extractor                                                         |
| --------------------------------- | ------------------- | ----------------------------------------------------------------- |
| `projects`                        | `dotnet-code-N`     | [`dotnet-code-model`](../dotnet-code-model/README.md) per project |
| `contexts` (`{project, context}`) | `dotnet-schema-N`   | [`efcore-schema`](../efcore-schema/README.md) per context         |
| `applications`                    | `dotnet-services-N` | [`dotnet-di`](../dotnet-di/README.md) per application             |

`dotnet`, `configuration`, `runtime` and `framework` pass to every part. Flows
start (`data.entry`) at the actions a route reaches (`http`) and a hosted
service's `ExecuteAsync` or `StartAsync` (`background`).
[`dotnet-feature-model`](../dotnet-feature-model/README.md) is the same join
with only this group, its inputs written at the top level.

## `typescript`

| Input      | Part                | Extractor                                                                  |
| ---------- | ------------------- | -------------------------------------------------------------------------- |
| `projects` | `typescript-code-N` | [`typescript-code-model`](../typescript-code-model/README.md) per tsconfig |

Its code models carry their own entries (`ui`, from Angular templates and
lifecycle hooks).

## The join

- A referenced project's stubs give way to that project's own entities.
- Code model relationships are kept; what a member reads becomes its
  `data.reads`, the short IDs it reads, instead of `reads` relationships, the
  bulk of a model.
- Tables and columns join with their containment and foreign keys, each with
  `data.context`; a primary key's columns carry `data.primaryKey`.
- `maps`: a property to the column it is mapped to.
- `resolves`: a service type to the implementation a container registers for it,
  with `data.lifetime` and `data.application`.
- `dispatches`: a called interface member to the same member of each
  implementation that resolves it.
- `requests`: a member that sends an HTTP request to each web action whose route
  (`data.route`) its address ends with, so a flow goes on from a page to the
  server. Where an application is served (its path base) is deployment
  configuration, so only the end of the address is compared, and a relative
  address (`api/x`) may match the end of a longer route; see the
  [code model](../../../docs/models/code-model.md#requests-between-languages).
- SQL migrations: where no ORM's model describes the database, the tables,
  columns, primary keys and foreign keys a repository's migrations build join as
  its schema, one per folder (`data.context`): Flyway's versioned scripts
  (`V1__init.sql`, applied by version), `*.up.sql`, the `.sql` files of a
  `migration` or `migrations` folder, and `schema.sql`, outside installed
  packages, build output and tests. `CREATE TABLE`, `ALTER TABLE` (columns,
  constraints, renames, types, nullability) and `DROP TABLE` are applied in
  order; partitions, views, indexes, functions and data are passed over.
  `metadata.migratedTables` counts the tables.
- gRPC: the services and RPCs the repository's `.proto` files declare link each
  member calling an RPC through a client of its service to the methods serving
  it (`requests`, through an `external` of category `grpc`), in Python, Kotlin,
  Java and Node; each serving method is a `grpc` entry with `data.rpc`, and
  `metadata.rpcCalls` counts the calls linked; see the
  [code model](../../../docs/models/code-model.md#grpc-between-services).

Members no flow can pass through (no relationship but their declaration, and not
an entry) are kept, so class diagrams show every member and what nothing uses
can be found; a referenced project's stubs among them are dropped. To stay
within the extraction limits (10,000 entities, 8 MiB) for a whole repository, a
model past 8,000 entities drops its own such members too. Either way they are
counted in `metadata.pruned`, and IDs are short hashes of the full symbol IDs.
The same symbol has the same ID in every revision. `metadata.languages` lists
the languages joined.

A part that fails fails the whole extraction, with the part named.
