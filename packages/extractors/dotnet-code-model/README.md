---
description: "A C# project's types, members and how they use each other, via Roslyn (dotnet-code-model)"
---

# .NET code model — `dotnet-code-model`

A C# project's own types and members, and how they use each other, read from the
same replayed compilation as
[`dotnet-public-api`](../dotnet-public-api/README.md): the project's build
reports its compiler arguments and the helper replays them with the SDK's
Roslyn. Nothing is loaded or run. It shares the .NET helper and configuration
described in [.NET support](../dotnet-support/README.md).

Only the project's own source counts: generated sources (source generators,
Razor views) and other assemblies are left out, though a type's external base
type and interfaces are kept as `data.base` and `data.interfaces`. Types and
members of the projects it references are kept as stubs (`data.stub`,
`data.assembly`) under the IDs their own code model gives them, so a flow that
crosses into a shared library can be joined with that library's model.

Entities:

- `type`: classes, interfaces, records, structs, enums and delegates, with
  `data.typeKind`, `namespace`, `signature` and `accessibility`.
- `member`: fields, properties, events, methods and constructors, with
  `data.memberKind`, `signature`, `type` or `returns`, and `accessibility`.
  Accessors, backing fields and the members the compiler adds to records are
  left out; an accessor's body counts as its property's.
- `sql`: a raw SQL statement a member runs through EF Core (`ExecuteSql`,
  `FromSql`, `SqlQuery` and their variants), Dapper, or an ADO.NET command, with
  `data.api`, `data.text` when it is known at compile time (interpolated or
  concatenated values show as `{…}`), `data.tables` inferred from that text and
  `data.line`. The tables are a reading of the text, not a check against the
  database.

Relationships:

| Kind                     | From → to                         | Meaning                                                                                                                                                   |
| ------------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contains`               | type → member, type → nested type | Declaration                                                                                                                                               |
| `inherits`, `implements` | type → type                       | Base type and interfaces in the project                                                                                                                   |
| `holds`                  | type → type                       | A field or property whose type mentions the target (`data.member`)                                                                                        |
| `uses`                   | type → type                       | A method or constructor parameter whose type mentions the target                                                                                          |
| `calls`                  | member → member                   | A call or construction, `data.order` within the caller and `data.line`                                                                                    |
| `reads`, `writes`        | member → member                   | A property or field read or written                                                                                                                       |
| `assigns`                | member → member                   | `target = source` between two members, `data.in` the member it happens in                                                                                 |
| `sets`                   | member → member                   | A constant or enum member assigned to the target, `data.value`                                                                                            |
| `persists`               | member → type                     | An EF Core write of the project's entity type: `Add`, `Update`, `Remove`, `Attach`, `ExecuteUpdate`, `ExecuteDelete` and their variants, `data.operation` |
| `runs`                   | member → sql                      | A raw SQL statement the member runs                                                                                                                       |

[`efcore-schema`](../efcore-schema/README.md) gives each column
`data.properties`, the IDs this model gives the CLR properties mapped to it, so
a member that writes a property can be followed to the column it lands in.

A call through an interface ends at the interface's member; which implementation
runs is the container's choice (see [`dotnet-di`](../dotnet-di/README.md)).
