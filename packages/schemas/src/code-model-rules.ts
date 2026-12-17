// The data rules of the `code-model/v0` vocabulary (docs/models/code-model.md), listed in `dataRules`.
import type {DataRule} from './domains.js'

export const codeModelDataRules = [
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'entities',
    kinds: ['type'],
    fields: {
      typeKind: {type: 'string', description: 'What kind of type: `class`, `interface`, `record class`, `struct`, `enum`, …'},
      namespace: {type: 'nullable-string', description: 'Its namespace or module; null at the top level.'},
      signature: {type: 'string', description: 'Its name as the language writes it, with type parameters.'},
      project: {type: 'string', description: 'The project it belongs to (joined models).'},
      stub: {type: 'boolean', description: "Whether it stands for a referenced project's type, until that project's model is joined."},
      assembly: {type: 'string', description: 'The assembly or package a stub comes from.'},
      annotations: {
        type: 'strings',
        description: 'The names of its annotations, attributes or decorators (`Entity`, `Bean`, `Input`): what a framework reads it by.',
      },
      routes: {
        type: 'strings',
        description: "The pages a router shows it at, as full paths (`/admin/orders/:id`), from the program's route tables.",
      },
    },
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'entities',
    kinds: ['member'],
    fields: {
      memberKind: {type: 'enum', values: ['field', 'property', 'event', 'constructor', 'method'], description: 'What kind of member.'},
      signature: {type: 'string', description: 'Its declaration as the language writes it.'},
      type: {type: 'string', description: "A field's, property's or event's type."},
      returns: {type: 'string', description: "A method's return type."},
      sourceHash: {type: 'string', description: "A digest of its declaration's text: a change to the text changes the member."},
      branches: {
        type: 'number',
        description: 'The ways through its body: one, and one more for each branch, loop, caught exception and `&&` or `||` (cyclomatic complexity).',
      },
      entry: {
        type: 'enum',
        values: ['http', 'background', 'ui', 'grpc'],
        description:
          'Where a flow starts: a web action, a hosted service or a gRPC method a server serves (joined models), or a UI event or lifecycle hook.',
      },
      triggers: {
        type: 'strings',
        description: 'What starts a `ui` entry: a template event and its element (`(click) <button>`), or a lifecycle hook.',
      },
      route: {type: 'string', description: "The route a web action answers, without the application's path base (`api/orders/{id}`)."},
      httpMethod: {type: 'string', description: 'The HTTP method a web action answers, when it names one.'},
      rpc: {type: 'string', description: 'The gRPC method a `grpc` entry serves, as its service names it (`shop.Orders/Place`).'},
      reads: {type: 'strings', description: 'The IDs of the members it reads (joined models).'},
      annotations: {
        type: 'strings',
        description: 'The names of its annotations, attributes or decorators (`Entity`, `Bean`, `Input`): what a framework reads it by.',
      },
      stub: {type: 'boolean', description: "Whether it stands for a referenced project's member."},
      assembly: {type: 'string', description: 'The assembly or package a stub comes from.'},
    },
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'entities',
    kinds: ['sql'],
    fields: {
      api: {type: 'string', description: 'The API that runs it: `ef`, `dapper` or `command`.'},
      text: {type: 'nullable-string', description: 'The statement as the compiler knows it; null when it is computed at run time.'},
      tables: {type: 'strings', description: 'The tables its text names, inferred.'},
      via: {type: 'nullable-string', description: 'The member it was passed on through, when a caller supplied the text.'},
    },
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'entities',
    kinds: ['external'],
    fields: {
      category: {type: 'enum', values: ['http', 'mail', 'package', 'grpc'], description: 'How the call leaves the process.'},
      method: {type: 'nullable-string', description: "An HTTP request's method, or a gRPC call's RPC."},
      target: {
        type: 'nullable-string',
        description: "An HTTP request's address, or the expression it comes from; a gRPC call's path (`/shop.Orders/Place`).",
      },
      assembly: {type: 'nullable-string', description: 'The package a call goes into.'},
      via: {type: 'string', description: 'The member it was sent through, when a caller supplied its address.'},
    },
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'entities',
    kinds: ['service'],
    fields: {
      name: {type: 'string', description: 'Its name in the Compose file or Kubernetes manifest.'},
      source: {type: 'strings', description: 'Where it is declared: `compose`, `kubernetes`.'},
      directory: {
        type: 'string',
        description: 'The folder it is built from, relative to the repository; absent for an image built elsewhere.',
      },
      image: {type: 'string', description: 'The image it runs.'},
      ports: {type: 'strings', description: 'The ports it listens on.'},
    },
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['calls'],
    fields: {order: {type: 'number', description: 'Its place among the calls the method makes, from 0.'}},
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['assigns'],
    fields: {in: {type: 'string', description: 'The ID of the member the assignment happens in.'}},
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['sets'],
    fields: {value: {type: 'string', description: 'The constant or enum member it sets.'}},
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['persists'],
    fields: {operation: {type: 'string', description: 'The ORM operation: `Add`, `Update`, `Remove`, `ExecuteUpdate`, …'}},
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['holds'],
    fields: {member: {type: 'string', description: 'The ID of the field or property that holds it.'}},
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['requests'],
    fields: {
      external: {type: 'string', description: 'The ID of the HTTP request or gRPC call (`external`) that reaches the action or method.'},
      candidate: {type: 'boolean', description: 'Whether other actions or methods match the request too.'},
    },
  },
  {
    schema: 'architecture/v0',
    vocabulary: 'code-model/v0',
    collection: 'relationships',
    kinds: ['connects'],
    fields: {
      protocols: {
        type: 'strings',
        description: 'How it talks to the other service: `grpc`, `http`, `postgresql`, `redis`, …; empty when it only waits for it.',
      },
      via: {type: 'strings', description: 'The environment variables naming the address, or `depends_on`.'},
    },
  },
] as const satisfies readonly DataRule[]
