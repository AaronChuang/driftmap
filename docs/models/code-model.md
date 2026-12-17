# One model for code

Status: **draft**. Two built-in extractors write this model,
[`dotnet-code-model`](../../packages/extractors/dotnet-code-model/README.md)
(C#) and
[`typescript-code-model`](../../packages/extractors/typescript-code-model/README.md)
(TypeScript, with Angular's entries), and
[`feature-model`](../../packages/extractors/feature-model/README.md) joins it
with the database and dependency-injection models. The
[archify renderer](../../packages/renderers/archify/README.md) presents the
joined model. Extractors for other languages (TypeScript first) write the same
vocabulary, so the joining and the renderer work for them unchanged.

The model answers the questions a reviewer of a large change asks before reading
a diff line by line: which entry points does this change reach, which methods
run on the way, what data moves between members, and what the flow writes to a
database or sends out of the process.

## Ground rules

- **Read from the compiler, not from text.** An extractor uses the language's
  own compiler (Roslyn for C#, the TypeScript compiler for TypeScript) on the
  project's own build, so overloads, generics, extension methods and interfaces
  resolve as the program does. Nothing is run.
- **A project's own code.** Types and members of the project, and of the
  projects it references in the same repository, are entities. A referenced
  project's members appear as stubs (`data.stub: true`) until its own model is
  joined; framework and package code is not modeled, except where a call leaves
  the process (`external`).
- **Stable identity.** An entity's ID names its symbol, the same in every
  revision: for C#, `code:` followed by the symbol's documentation comment ID
  (`code:M:Shop.Store.Save(Shop.Order)`); for TypeScript, `ts:`, `T` (type), `M`
  (method or constructor) or `P` (data member), the file and the name
  (`ts:M:src/app/store.service.ts#StoreService.save`); a file's top-level
  functions and variables are members of a `module` type, the file
  (`ts:M:src/app/site.ts#login`). A joined model may shorten IDs, the same
  symbol always to the same short ID.
- **No positions in data.** Line numbers move whenever code above them moves,
  and a comparison would report every member below an edit as modified. Where a
  declaration is lives in `evidence`, which comparisons ignore; `data` holds
  only what the code means.
- **Text known at compile time.** SQL statements and HTTP addresses are recorded
  when the compiler can know them: constants, interpolated and concatenated
  strings (other parts shown as `{expression}`), locals assigned once,
  `Uri.TryCreate` and `new Uri`, and properties the code sets to constants (each
  such value, marked `candidate`). Anything else is recorded as unknown, never
  guessed.

## Entities

| Kind       | What it is                                                                         | `data`                                                                                                                                                                                                                                          |
| ---------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`     | A class, interface, record, struct, enum or delegate; a TypeScript module (a file) | `typeKind`, `namespace`, `signature`; `abstract`, `sealed`; `base` and `interfaces` for external ones; `project` (joined model); `annotations`; `routes`                                                                                        |
| `member`   | A field, property, event, constructor or method                                    | `memberKind`, `signature`, `type` (field, property, event) or `returns` (method), `accessibility`, `static`; `sourceHash`; `branches` (method); `entry` and `triggers` (see below); `route` and `httpMethod` for a web action; `reads` (joined model); `annotations` |
| `sql`      | A raw SQL statement a member runs                                                  | `api` (`ef`, `dapper`, `command`), `text` (null when unknown), `tables` (inferred from the text), `via` (the member it was passed on through), `candidate`                                                                                      |
| `external` | A call that leaves the process                                                     | `category` (`http`, `mail`, `package`, `grpc`), `method`, `target`, `assembly` (the package it goes through), `via` (the member it was sent through, when a caller supplied its address)                                                        |
| `service`  | A service the repository deploys (joined model)                                    | `name`, `source` (`compose`, `kubernetes`), `directory` (the folder it is built from), `image`, `ports`                                                                                                                                         |

Every entity also carries `accessibility`, and `stub` and `assembly` when it
stands for a referenced project's symbol.

`annotations` names a type's or member's annotations, attributes or decorators
(`Entity`, `Bean`, `JsonInclude`, `Input`), without arguments: what tells that a
framework calls, fills or reads it.

A method's or property's `evidence` holds `declaration` (its first line and
column) and `declaration-end` (its last line): a renderer reads its text from
the repository at the revision shown, and `sourceHash`, a digest of that text,
makes a change to it a change of the member.

A method's `branches` is the number of ways through its body, its cyclomatic
complexity: one, and one more for each `if`, loop, `case` (not the default),
caught exception, conditional expression and `&&` or `||` (and Kotlin's `?:`,
TypeScript's `??`). A function or class declared inside it is counted as a
member of its own; a lambda written inside it is counted with it. The TypeScript
code model, `dotnet-code-model` and `source-code-model` (Kotlin, Java, Python, Go)
count it.

## Relationships

| Kind         | From → to                         | Meaning                                                              | `data`                          |
| ------------ | --------------------------------- | -------------------------------------------------------------------- | ------------------------------- |
| `contains`   | type → member, type → nested type | Declares                                                             |                                 |
| `inherits`   | type → type                       | Base class                                                           |                                 |
| `implements` | type → type                       | Interface                                                            |                                 |
| `holds`      | type → type                       | A field or property of that type (composition)                       | `member`                        |
| `uses`       | type → type                       | A parameter of that type; a value of it the type's code creates      |                                 |
| `calls`      | member → member                   | A call, in the order the method makes it                             | `order`                         |
| `reads`      | member → member                   | Reads a field or property                                            |                                 |
| `writes`     | member → member                   | Writes a field or property                                           |                                 |
| `assigns`    | member → member                   | `target = source`: data moving between members                       | `in` (the member it happens in) |
| `sets`       | member → member                   | `target = constant`: a state value, not data moving                  | `value`                         |
| `persists`   | member → type                     | An ORM write of an entity type (`Add`, `Update`, `ExecuteUpdate`, …) | `operation`                     |
| `runs`       | member → sql                      | Runs a statement                                                     |                                 |
| `contacts`   | member → external                 | Leaves the process                                                   |                                 |
| `requests`   | member → member                   | An HTTP request or gRPC call reaches its server (joined model)       | `external`, `candidate`         |
| `connects`   | service → service                 | A service reaches another, by an address or `depends_on` (joined)    | `protocols`, `via`              |

A field's or property's initializer (`_loaded = new(() => Load())`) belongs to
that member: its calls and reads are the member's. A method passed on as a
callback (`subscribe(this.load)`) is called from where it is passed.

## Entries

`data.entry` marks the members a flow starts from:

- `http`: a web controller's public action (C#, set when the model is joined).
- `grpc`: a method serving an RPC of a service the repository's `.proto` files
  declare, with `data.rpc` naming it (`fibon.BrainService/SubmitTask`); set when
  the model is joined (see [gRPC between services](#grpc-between-services)).
- `background`: a hosted service's `ExecuteAsync` or `StartAsync` (C#, set when
  joined).
- `ui`: an Angular component's or directive's method that a template event
  (`(click)="save()"`), a `@HostListener` or a lifecycle hook (`ngOnInit`, …)
  calls (TypeScript, set by the code model, which reads the component's
  template). `data.triggers` lists what calls it: `(click) <button> Save`,
  `ngOnInit`; a control's trigger ends with the words a person sees on it, its
  own text (a quoted interpolation's string kept, a computed one left out) or
  else its `aria-label`, `title`, `label`, `placeholder`, `alt` or `value`,
  static or bound to a quoted string (`:aria-label="t('chat.send')"` shows
  `chat.send`). Templates are read as text, for their binding syntax only; a Pug
  template (a Vue `<template lang="pug">`, an Angular `templateUrl` ending in
  `.pug`) is read as the HTML its tags render, its code never run. A guard or
  resolver a route table names (`canActivate`, `canActivateChild`,
  `canDeactivate`, `canMatch`, `canLoad`, `resolve`) is an entry too: a class's
  method of the key's name, a function, or the function a factory call is, with
  triggers such as `canActivate /admin`; one written inline is a member of its
  own, `canActivate@12`, named for its key and line. A constructor or field
  registering an Angular `effect` (or a render hook) is an entry with that
  trigger.

An event a component raises is a call of the handlers its parent's template
binds to it, in the order the emit has among the raising member's calls: an
Angular output's `emit` (`@Output()` or `output()`, by alias where it has one;
the parent binds it on a tag or attribute the child's selector names) and a Vue
`emit('save')` through `defineEmits` (bound as `@save` or `@toggle-sub-block`
for `toggleSubBlock` on the tag of the imported component). An Angular `model()`
raises `nameChange` when it is set or updated. A Vue template raising an event
itself (`@click="$emit('remove')"`) gives the parent's handler that control's
trigger too.

## Pages

A component's type (a class, or the module of a Vue or React component) carries
`data.routes`: the full paths a router shows it at (`/admin/orders/:id`). They
come from the program's route tables, arrays of objects with a string `path`
naming a component (`component`, `loadComponent`, `element`, `Component`,
`lazy`) or children (`children`, `loadChildren`): Angular's `Routes`, Vue
Router's `routes` and React Router's route objects. A component is named
directly, by a lazy import, or as JSX; a child's path joins its parent's unless
it starts with `/`, and a table no other names is mounted at the root. React
Router's `<Routes>` of `<Route path element>`s are a table too, nested `<Route>`s
its children and an `index` route at its parent's path; a lazy `loadChildren`
naming an Angular module reads the routes its `RouterModule.forChild(…)` holds.

## The joined model

`feature-model` joins one revision's code models, database schemas and
dependency-injection containers into one extraction:

- `table`, `column` and `relation` from the database model, and `maps` (property
  → column) from the ORM's mapping; a primary key's columns carry
  `data.primaryKey`, since the key itself doesn't join. Where no ORM's model
  describes the database, the tables a repository's SQL migrations build
  (Flyway's `V1__…sql`, `*.up.sql`, a `migrations` folder's scripts,
  `schema.sql`) stand for it, one schema per folder;
- `resolves` (interface type → implementation type, `lifetime`, `application`)
  from the container, and `dispatches` (interface member → implementing member),
  so a flow follows a call through an interface;
- `data.entry` on the .NET members a flow starts from (see Entries); a
  TypeScript code model's own entries stay;
- `data.reads` on each member: the IDs it reads, in place of `reads`
  relationships, which would add more items than every other kind together;
- members no relationship connects are kept, unless they are stubs or the model
  would pass 8,000 entities, and IDs are shortened.

## Deployed services

The joined model also reads the repository's Compose files
(`docker-compose*.yml`, `compose*.yaml`) and Kubernetes manifests (any other
YAML holding a workload, `Service` or `ConfigMap`; a Helm template isn't YAML
and is passed over). Each Compose service and each workload is a `service`; a
Kubernetes `Service` is another name for the workloads its selector picks. A
service's `directory` is its Dockerfile's folder; a workload's is the one folder
with a Dockerfile named like it or its image. A renderer places a project under
the service built from the deepest folder holding it.

`connects` comes from each address in a service's environment (a URL, a
`host:port`, a `${NAME:-default}`; ConfigMap references resolved) that names
another service, by its name, an alias or a cluster DNS name's first label, and
from `depends_on`. Its protocol is the address's scheme, else `grpc` for a
variable named `…GRPC…`, else the target image's (`postgres`, `redis`, …), else
`http` for a `…URL…` or `…HTTP…` variable, else `tcp`.

## Requests between languages

A web action carries the route it answers (`data.route`, its attributes
combined, or the conventional `{controller}/{action}`; constraints dropped,
`[controller]` and `[action]` replaced) and its method (`data.httpMethod`). The
application's path base is deployment configuration and is not part of the
route.

A request whose address is made of the sender's own parameters
(`fetch(`${BASE}/api/${path}`)` in a `siteFetch(path)` helper) is also recorded
at each caller that passes a known value, with `via` naming the helper, as raw
SQL passed on to a helper is.

The joined model links a member that sends a request to each action whose route
its address ends with (`requests`): segments compare case-insensitively, a route
parameter matches any segment, and an unknown part of the address (`{baseUrl}`)
matches any segment or, leading the address, the rest of the route. A relative
address (`api/attachment`, resolved against the page's own address) may also
stand for the end of a longer route (`portal/api/attachment`): the path the page
is served at is deployment configuration. Such a match, like one through an
unknown part, is not exact. Exact matches win; a request several actions match
is linked to each as a `candidate`, and one more than three match is left
unlinked. A flow follows `requests`, so a change on the server reaches the pages
that call it.

## gRPC between services

The joined model reads the services and RPCs the repository's `.proto` files
declare (outside installed packages and build output) and links each call of an
RPC to the methods serving it, across languages, by reading the members' code:

- A member calls an RPC where its code calls a method of the RPC's name
  (`stub.SubmitTask(`, `brainService.submitTask(`, case aside, or binds one with
  `.bind(`) in a file that makes or uses a client of its service:
  `BrainServiceStub`, `BrainServiceCoroutineStub` (grpc-java and grpc-kotlin),
  kotlinx-rpc's `withService<BrainService>`, `new proto.BrainService(`
  (@grpc/proto-loader), or the Python module generated from the service's file
  (`brain_service_pb2`).
- A member serves an RPC where its type extends what the service generates
  (`BrainServiceServicer`, `…BrainServiceImplBase`,
  `…BrainServiceCoroutineImplBase`, or kotlinx-rpc's `BrainService` interface)
  and has the RPC's name, or where a Node server registers it for the RPC
  (`server.addService(proto.WorkerService.service, {ControlDocker: handle})`).

Each call is an `external` of category `grpc` (`method` the RPC, `target` its
path, `/fibon.BrainService/SubmitTask`) the member `contacts`, and `requests`
the methods serving it, a `candidate` each when several do and none when more
than three do; each serving method is a `grpc` entry. Code `protoc` generates
(`_pb2`, `_pb.js`) is not read. A client made in one file and handed to another
that neither makes one nor imports the service's generated module is not
followed.

## Not modeled

- Reflection, dynamic dispatch and code generated at run time.
- Values computed at run time: a SQL text or address built from them is recorded
  as unknown or as the expression it comes from.
- Package internals: a call into a package is a step of the flow only when it
  leaves the process (`external`).
