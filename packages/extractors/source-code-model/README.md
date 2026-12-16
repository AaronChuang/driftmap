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
| `language` | The language to read: `java` or `kotlin`, `python`, or `go`          |
| `root`     | The directory whose sources are read (default: the whole repository) |

Tests are left out: files under a `test`, `tests`, `androidTest` or
`testFixtures` directory, and files named `*Test`, `*Tests`, `*IT`, `test_*`,
`*_test` or `conftest`. Each type's `data.project` is the build file (`pom.xml`,
`build.gradle`, `build.gradle.kts`, `pyproject.toml`, `setup.py`, `setup.cfg`)
of the deepest project directory that holds it.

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
type takes its constructor call's (`val rest = RestTemplate()`) or the type a
Koin delegate names (`by inject<OrderService>()`), and a call named for a type
is a constructor call.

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
- Ktor (files importing `io.ktor.server…`): each handler the routing DSL
  registers (`get("/orders/{id}") { … }`) is a method of its own, named for its
  HTTP method and full path (`jvm:M:app.OrderRoutesKt.GET /api/orders/{id}()`),
  an `http` entry with its `route` and `httpMethod`. The path joins the
  `route("/…")` blocks around it and the paths the own route functions it is in
  are called at (`route("/api") { orderRoutes() }`), from the functions no other
  route function calls. Its code is the handler's, after the parameters and
  locals of the functions it is written in, so calls through them resolve; those
  functions only register it.
- Requests (`external`, `contacts`) through `RestTemplate`, `WebClient`,
  `RestClient` and `@FeignClient` interfaces; statements (`sql`, `runs`) through
  `@Query`, `JdbcTemplate`, `NamedParameterJdbcTemplate`, `JdbcClient`, JDBC's
  `Connection` and `Statement` and JPA's `EntityManager`; entity writes
  (`persists`) through Spring Data repositories' `save…` and `delete…` and
  `EntityManager`.
- Exposed: a DSL statement on a table object (`OrdersTable.insert { … }`,
  `update`, `upsert`, `deleteWhere`, `selectAll` and their kin) is a `sql`
  entity with `api` `exposed`, labelled with its operation and table
  (`update orders`) and `tables` holding the table: the name the object's
  `Table("orders")` (or `IntIdTable`, `UUIDTable`, …) gives it, else the
  object's name without `Table`. Exposed's DAO entities are not read.

Not modeled: lambdas' parameter types (their calls are kept when the receiver's
type is known otherwise), generics' type arguments as receiver types,
reflection, and calls into packages other than those above.

## Python

`python` reads a project's `.py` files, leaving out migrations (`alembic`,
`migrations`) and virtual environments. A file is named as Python imports it:
its path from its project's directory, without a `src/` layout's `src`, an
`__init__.py` being its package. Imports resolve between own modules, relative
ones too; anything else is a package's name. An import inside a function or
method (done there to load lazily or to avoid a cycle) binds its name for the
whole module, unless the module's own imports bind that name.

- `type` entities for classes (`enum` for `Enum` subclasses, `interface` for
  `Protocol`s) and for each module with functions or variables (`typeKind`
  `module`), all in their package's namespace. IDs name the module and class:
  `py:T:app.models.Order`, `py:M:app.crud.get_order`,
  `py:P:app.models.Order.status`.
- `member` entities for functions, methods (`__init__` as the constructor),
  class attributes, the attributes `__init__` assigns to `self`, and module
  variables.
- `inherits` between own classes, `holds` for attributes annotated with own
  classes and `uses` for parameters, through aliases like
  `CurrentUser = Annotated[User, Depends(…)]` too.
- `calls` in order, `reads`, `writes`, `assigns` and `sets`. A receiver is typed
  from annotations, the class a call constructs, what a module variable or an
  attribute is assigned where it is declared
  (`self.payments = PaymentClient()`), own functions' return annotations,
  properties and pydantic's `model_validate`. A receiver whose type the sources
  don't say is left unlinked.
- FastAPI: a function decorated with a router's or app's method (`@router.get`)
  is an `http` entry. Its `route` joins the prefixes of its router and of every
  `include_router` that mounts it, constants read (`settings.API_V1_STR`). The
  dependencies FastAPI calls first (`Depends` in parameters, `Annotated` aliases
  and routers' `dependencies`) are its first calls, and
  `BackgroundTasks.add_task` calls its task. Celery tasks, scheduled jobs and
  startup events are `background` entries.
- Statements (`sql`, `runs`) run through SQLAlchemy's and SQLModel's sessions
  and connections: `select`, `insert`, `update` and `delete` with the tables of
  the models they name (`__tablename__`, else the class name in lowercase),
  `text("…")` with its SQL, and `session.get`; entity writes (`persists`)
  through `session.add`, `merge` and `delete`. Requests (`external`, `contacts`)
  through `requests` and `httpx`, their functions and clients.

Not modeled: types that only flow through untyped parameters or containers,
decorators other than those above, Django and Flask, and dynamic attribute
access.

## Go

`go` reads a module's `.go` files, leaving out `_test.go` files, `vendor` and
`testdata`. A file's package is its module's path (from `go.mod`) and its
directory; its namespace is the directory from the module's root.

- `type` entities for structs (`class`), interfaces, named types with constants
  declared of them (`enum`), and each package with functions or variables
  (`typeKind` `module`). IDs name the package path:
  `go:T:example.com/shop/orders.Order`,
  `go:M:example.com/shop/orders.Service.Place`,
  `go:P:example.com/shop/orders.Order.Status`.
- Methods belong to their receiver's type wherever they are declared. An
  embedded own struct is `inherits` (its methods and fields are promoted); an
  embedded package type is `data.base`. A type `implements` an own interface by
  having its methods. `holds` and `uses` for fields and parameters of own types.
- `calls` in order, `reads`, `writes`, `assigns` and `sets` (a field set to a
  constant: `order.Status = StatusPlaced`). Receivers are typed from
  declarations, `:=` (a call's first result), composite literals, conversions,
  fields and own functions' results; a call through an interface calls the
  interface's method.
- Routes: routers are followed from where they are made (`gin.Default()`,
  `chi.NewRouter()`, `http.NewServeMux()`) through `Group`, `Route`, `With` and
  `Mount`, and into own functions they are passed to, so a handler's `route`
  joins every prefix on the way. Middleware a router `Use`s runs first in the
  handlers registered after it (Gin copies a group's middleware when the group
  is made). `ServeMux` patterns with a method (`"GET /healthz"`) give
  `httpMethod`.
- Statements (`sql`, `runs`) through `database/sql`'s and sqlx's `DB`, `Tx` and
  `Conn`, constants in their text read; GORM's chains read a table from `Model`,
  `Table` or the destination's type (`TableName()`, else the struct's name in
  snake case and plural), writes (`persists`) through `Create`, `Save`, `Delete`
  and `Updates`, and `Raw`/`Exec` with their SQL. Requests (`external`,
  `contacts`) through `http.Get`, `http.Post` and a client's `Do` of a request
  `http.NewRequest` built.

Not modeled: generics' type arguments, values that only flow through
`interface{}`, closures stored in variables, and other routers and ORMs.
