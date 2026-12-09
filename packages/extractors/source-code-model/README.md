---
description: "A project's types, members, calls, entries, HTTP requests and SQL, read from its sources with tree-sitter (source-code-model)"
---

# Source code model — `source-code-model`

A project's own types and members and how they use each other, in the
[`code-model/v0`](../../../docs/models/code-model.md) vocabulary, read from its
sources with [tree-sitter](https://tree-sitter.github.io/). It needs no
toolchain and runs nothing of the project's, so it needs no trust.

| Input      | Meaning                                                              |
| ---------- | -------------------------------------------------------------------- |
| `language` | The language to read: `java` or `kotlin`                             |
| `root`     | The directory whose sources are read (default: the whole repository) |

Tests are left out: files under a `test`, `tests`, `androidTest` or
`testFixtures` directory, and files named `*Test`, `*Tests` or `*IT`. Each
type's `data.project` is the build file (`pom.xml`, `build.gradle`,
`build.gradle.kts`) of the deepest project directory that holds it.

## Java and Kotlin

`java` and `kotlin` read a project's Java and Kotlin sources together into one
index, so calls between the two languages resolve. Each language's syntax is
read into one shape (`src/jvm/ir.rs`); resolution, Spring and the model's
entities are written once for both (`src/jvm`).

Kotlin reads as the compiler makes it: a file's top-level functions and
properties are members of its facade class (`OrdersKt`), a companion object's
members are its class's static members, an `object` is a type, a data class is a
`record`, a primary constructor's `val` and `var` parameters are properties, and
an `init` block runs with the primary constructor. A property without a declared
type takes its constructor call's (`val rest = RestTemplate()`), and a call
named for a type is a constructor call.

- `type` entities for classes, interfaces, enums, records and annotation types,
  with nested types inside their outer type; `member` entities for fields, enum
  constants, record components, methods and constructors. IDs name the qualified
  type (`jvm:T:shop.Order`), and a method its parameter types
  (`jvm:M:shop.OrderService.place(Order)`), so overloads stay apart and IDs
  don't move when lines do.
- `inherits`, `implements`, `holds` (a field's type and its type arguments) and
  `uses` (a parameter's type) between own types; external supertypes as
  `data.base` and `data.interfaces`.
- `calls` in order, `reads`, `writes`, `assigns` and `sets`, from method and
  constructor bodies and field initializers. A call's receiver is typed from
  what the sources declare: `this`, fields (inherited ones too), parameters,
  locals (`var` from its initializer), casts, `new` and the return types of own
  methods. A receiver whose type isn't written down is left unlinked.
- Spring: a `@RestController` or `@Controller` method with a mapping annotation
  is an `http` entry with its `route` (the class's `@RequestMapping` prefix and
  its own path, constants read) and `httpMethod`; `@Scheduled` and message
  listener methods are `background` entries.
- Requests (`external`, `contacts`) through `RestTemplate`, `WebClient`,
  `RestClient` and `@FeignClient` interfaces; statements (`sql`, `runs`) through
  `@Query`, `JdbcTemplate`, `NamedParameterJdbcTemplate`, `JdbcClient`, JDBC's
  `Connection` and `Statement` and JPA's `EntityManager`; entity writes
  (`persists`) through Spring Data repositories' `save…` and `delete…` and
  `EntityManager`.

Not modeled: lambdas' parameter types (their calls are kept when the receiver's
type is known otherwise), generics' type arguments as receiver types,
reflection, and calls into packages other than those above.
