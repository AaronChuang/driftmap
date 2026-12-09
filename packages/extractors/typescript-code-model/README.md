---
description: "A TypeScript project's classes, members, calls, reads, writes, assignments and HTTP requests (typescript-code-model)"
---

# TypeScript code model — `typescript-code-model`

A TypeScript program's own classes, interfaces, enums and members, and how they
use each other, in the [`code-model/v0`](../../../docs/models/code-model.md)
vocabulary. It runs in the [Node helper](../typescript-support/README.md) with
the repository's own `typescript` package and Node.js, and runs nothing of the
project's.

| Input      | Meaning                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------- |
| `tsconfig` | The tsconfig whose program is modeled, such as an Angular application's `tsconfig.app.json` |

What it records:

- `type` and `member` entities for the program's sources outside `node_modules`,
  without `*.spec.*` and `*.test.*` files; constructor parameter properties
  (`constructor(private api: Api)`) are data members, and a file's top-level
  functions and variables are the members of a `module` type named for the file
  (a variable holding a function is a method).
- `calls` in order, `reads`, `writes`, `assigns` (member to member) and `sets`
  (member to a constant), from method and accessor bodies and field
  initializers.
- `external` HTTP requests through Angular's `HttpClient` (`get`, `post`, …,
  `request`), `fetch` and axios, with the address as the compiler knows it:
  literals, template literals, concatenation, and constants or fields
  initialized to them; anything else as `{expression}`.
- Angular entries (`data.entry: "ui"`, with `data.triggers`): a component's or
  directive's methods that its template's events call (`(click)="save()"`, read
  from `template` or `templateUrl`), `@HostListener` methods and lifecycle
  hooks.
- React components (`data.component: "react"`): a file's top-level function, or
  a variable holding one, named with a capital letter and returning JSX. One
  whose JSX binds events (`onClick`, `onSubmit`, …) or that runs effects
  (`useEffect`) is a `ui` entry with them as `data.triggers`; the handlers and
  effects declared inside it are its code, and a component its JSX names
  (`<ArticleList />`) is called from it.
- Vue components: a `.vue` file's `<script>` and `<script setup>` are read as
  TypeScript at their own positions (as `Cart.vue.ts` beside it, which
  `import Cart from './Cart.vue'` resolves to), so its functions are members of
  a `module` type with `data.component: "vue"`. Its `setup` member runs the
  script's top-level code (composables, `onMounted`, `watch`) and is a `ui`
  entry; it calls the `setup` of each own component its template renders
  (`<article-preview>` is the imported `ArticlePreview`). A function its
  template's events call (`@click="save"`, `v-on:submit`) is a `ui` entry with
  them as `data.triggers`.
- Requests through axios: `axios.get(url)`, `axios(config)`, and an instance's
  methods, `axios.create({baseURL})`'s base address leading the request's.
  `data.assembly` names the package sending each request:
  `@angular/common/http`, `axios` or `fetch`.

The program needs the project's packages installed for types from them to
resolve; without them, `HttpClient` is still recognized by its declared type.
