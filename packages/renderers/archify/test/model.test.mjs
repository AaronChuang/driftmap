import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildModel, clearLabels, focusDiagram, parametersOf, typesOf, unreferencedTypes} from '../node_modules/.cache/test/model.js'

const row = (id, kind, label, data = {}, status = 'unchanged', ends = {}) => ({id, kind, label, data, status, ...ends})
const link = (id, kind, from, to, data = {}, status = 'unchanged') => row(id, kind, '', data, status, {from, to})

// A controller holds its options, implements a base, calls a verifier whose method is new, and a page requests it.
const entities = [
  row('C', 'type', 'AuthController', {typeKind: 'class', project: 'src/Web/Web.csproj'}),
  row('c.opts', 'member', '_options', {memberKind: 'field', type: 'Shop.Options', accessibility: 'Private'}),
  row('c.login', 'member', 'Login', {
    memberKind: 'method',
    signature: 'Shop.AuthController.Login(string? returnUrl, bool silent)',
    returns: 'System.Threading.Tasks.Task<Microsoft.AspNetCore.Mvc.IActionResult>',
    accessibility: 'Public',
  }),
  row(
    'c.sso',
    'member',
    'Sso',
    {memberKind: 'method', signature: 'Shop.AuthController.Sso(Shop.Request request)', returns: 'string', accessibility: 'Public'},
    'added',
  ),
  row('O', 'type', 'Options', {typeKind: 'class'}),
  row('o.a', 'member', 'Enabled', {memberKind: 'property', type: 'bool', accessibility: 'Public'}),
  row('B', 'type', 'ControllerBase', {typeKind: 'class', abstract: true}),
  row('V', 'type', 'Verifier', {typeKind: 'class'}),
  row(
    'v.verify',
    'member',
    'VerifyAsync',
    {memberKind: 'method', signature: 'Shop.Verifier.VerifyAsync(string token)', returns: 'Task<bool>', accessibility: 'Public'},
    'added',
  ),
  row('v.other', 'member', 'Unrelated', {
    memberKind: 'method',
    signature: 'Shop.Verifier.Unrelated()',
    returns: 'void',
    accessibility: 'Public',
  }),
  row('P', 'type', 'site', {typeKind: 'module', namespace: 'src/app/site'}),
  row('p.send', 'member', 'send', {memberKind: 'method', signature: 'send(path: string)', accessibility: 'Public'}),
  row('S', 'type', 'Stub', {stub: true}),
]
const relationships = [
  link('k1', 'contains', 'C', 'c.opts'),
  link('k2', 'contains', 'C', 'c.login'),
  link('k3', 'contains', 'C', 'c.sso', {}, 'added'),
  link('k4', 'contains', 'O', 'o.a'),
  link('k5', 'contains', 'V', 'v.verify', {}, 'added'),
  link('k6', 'contains', 'V', 'v.other'),
  link('k7', 'contains', 'P', 'p.send'),
  link('h1', 'holds', 'C', 'O', {member: 'c.opts'}),
  link('i1', 'inherits', 'C', 'B'),
  link('x1', 'calls', 'c.sso', 'v.verify', {order: 0}, 'added'),
  link('r1', 'requests', 'p.send', 'c.sso', {external: 'x'}, 'added'),
]

test('types carry their members, and a type changes with any of its members', () => {
  const model = buildModel(entities, relationships)
  assert.deepEqual([...model.types.keys()].toSorted(), ['B', 'C', 'O', 'P', 'V'], 'a stub is not a type of its own')
  assert.equal(model.types.get('C').changed, true)
  assert.equal(model.types.get('O').changed, false)
  assert.deepEqual(
    typesOf(model, true)
      .slice(0, 2)
      .map(type => type.label),
    ['AuthController', 'Verifier'],
    'changed types first',
  )
  const kinds = Object.fromEntries(model.edges.map(edge => [`${edge.from}->${edge.to}`, [edge.kind, edge.label ?? null, edge.status]]))
  assert.deepEqual(kinds, {
    'C->O': ['association', '_options', 'unchanged'],
    'C->B': ['inheritance', null, 'unchanged'],
    'C->V': ['dependency', null, 'added'],
    'P->C': ['dependency', 'HTTP', 'added'],
  })
})

test('a focus diagram places supertypes and callers above, held types beside and used types below, with its changes', () => {
  const {diagram, typeOf, hidden} = focusDiagram(buildModel(entities, relationships), 'C', {
    comparing: true,
    allMembers: true,
    dimUnused: false,
  })
  assert.equal(hidden, 0)
  const byLabel = Object.fromEntries(diagram.types.map(type => [type.label, type]))
  const at = label => [byLabel[label].row, byLabel[label].col]
  assert.deepEqual(at('ControllerBase'), [0, 2], 'the strongest above stands over the focus')
  assert.deepEqual(at('site'), [0, 1])
  assert.deepEqual(at('Options'), [1, 1])
  assert.deepEqual(at('AuthController'), [1, 2])
  assert.deepEqual(at('Verifier'), [2, 2])
  assert.equal(byLabel.AuthController.emphasis, 'primary')
  assert.equal(byLabel.AuthController.change, 'modified')
  assert.equal(byLabel.ControllerBase.kind, 'abstract')
  assert.deepEqual(
    byLabel.Verifier.methods,
    [{name: 'VerifyAsync', parameters: 'token: string', returns: 'Task<bool>', visibility: 'public', change: 'added'}],
    'only the members the focus touches',
  )
  assert.deepEqual(byLabel.AuthController.attributes, [{name: '_options', type: 'Options', visibility: 'private'}])
  assert.deepEqual(
    byLabel.AuthController.methods.map(method => [method.name, method.parameters, method.returns, method.change ?? null]),
    [
      ['Login', 'returnUrl: string?, silent: bool', 'Task<IActionResult>', null],
      ['Sso', 'request: Request', 'string', 'added'],
    ],
  )
  assert.equal(diagram.relationships.find(edge => edge.label === 'HTTP').change, 'added')
  assert.equal(typeOf.get(byLabel.Verifier.id), 'V')
})

test('private and internal members nothing reaches are possibly unused, and the diagram dims them', () => {
  const member = (id, label, data) => row(id, 'member', label, {memberKind: 'method', accessibility: 'Private', ...data})
  const model = buildModel(
    [
      row('A', 'type', 'Base', {typeKind: 'class'}),
      member('a.hook', 'hook', {accessibility: 'Protected'}),
      row('T', 'type', 'Service', {typeKind: 'class'}),
      member('t.run', 'run', {accessibility: 'Public'}),
      member('t.called', 'called'),
      member('t.read', 'cache', {memberKind: 'field'}),
      member('t.lonely', 'lonely'),
      member('t.internal', 'helper', {accessibility: 'Internal'}),
      member('t.hook', 'hook'),
      member('t.ctor', 'Service', {memberKind: 'constructor'}),
      member('t.init', 'init'),
      member('t.dunder', '__repr__'),
      member('t.entry', 'handle', {entry: {kind: 'http'}}),
      member('t.reader', 'reader', {accessibility: 'Public', reads: ['t.read']}),
      member('t.bean', 'clock', {annotations: ['Bean']}),
      member('t.override', 'quiet', {annotations: ['Override', 'Deprecated']}),
      member('t.main', 'Main', {static: true}),
      row('E', 'type', 'Order', {typeKind: 'class', annotations: ['Entity']}),
      member('e.id', 'id', {memberKind: 'field'}),
      member('e.audit', 'audit'),
    ],
    [
      link('k0', 'contains', 'A', 'a.hook'),
      link('e1', 'contains', 'E', 'e.id'),
      link('e2', 'contains', 'E', 'e.audit'),
      ...[
        't.run',
        't.called',
        't.read',
        't.lonely',
        't.internal',
        't.hook',
        't.ctor',
        't.init',
        't.dunder',
        't.entry',
        't.reader',
        't.bean',
        't.override',
        't.main',
      ].map((id, index) => link(`k${index + 1}`, 'contains', 'T', id)),
      link('i', 'inherits', 'T', 'A'),
      link('c', 'calls', 't.run', 't.called', {order: 0}),
    ],
  )
  assert.deepEqual(
    [...model.unused].toSorted(),
    ['e.audit', 't.internal', 't.lonely', 't.override'],
    'a neutral annotation keeps the mark; a framework one, an entity field and Main do not',
  )
  const service = focusDiagram(model, 'T', {allMembers: true}).diagram.types.find(type => type.label === 'Service')
  const dimmed = [...(service.attributes ?? []), ...service.methods].filter(each => each.dimmed).map(each => each.name)
  assert.deepEqual(dimmed.toSorted(), ['helper', 'lonely', 'quiet'])
  assert.equal(focusDiagram(model, 'T', {allMembers: true, dimUnused: false}).unused, 3, 'counted whether dimmed or not')
  const plain = focusDiagram(model, 'T', {allMembers: true, dimUnused: false}).diagram.types.find(type => type.label === 'Service')
  assert.equal(
    plain.methods.some(each => each.dimmed),
    false,
    'the switch turns the dimming off',
  )
})

test('in a comparison the focus shows its changed members, and how many unchanged ones it leaves out', () => {
  const model = buildModel(entities, relationships)
  const {diagram, hidden} = focusDiagram(model, 'C', {comparing: true})
  const focus = diagram.types.find(type => type.label === 'AuthController')
  assert.deepEqual(
    focus.methods.map(method => method.name),
    ['Sso'],
  )
  assert.equal(focus.attributes, undefined)
  assert.equal(hidden, 2)
  assert.equal(focusDiagram(model, 'O', {comparing: true}).hidden, 0, 'an unchanged focus shows every member')
  assert.equal(focusDiagram(model, 'C').hidden, 0, 'one revision shows every member')
})

test('a dependency is labelled only where the cards do not show it: a request, or a parameter type it never calls', () => {
  const extra = [
    row('W', 'type', 'Worker', {typeKind: 'class'}),
    row('w.a', 'member', 'Alpha', {memberKind: 'method'}),
    row('w.b', 'member', 'Beta', {memberKind: 'method'}),
    row('w.c', 'member', '.ctor', {memberKind: 'constructor'}),
    row('Q', 'type', 'Query', {typeKind: 'record'}),
  ]
  const links = [
    link('kw1', 'contains', 'W', 'w.a'),
    link('kw2', 'contains', 'W', 'w.b'),
    link('kw3', 'contains', 'W', 'w.c'),
    link('y1', 'calls', 'c.login', 'w.a'),
    link('y2', 'calls', 'c.login', 'w.c'),
    link('y3', 'calls', 'c.sso', 'w.b', {}, 'added'),
    link('u1', 'uses', 'C', 'Q'),
  ]
  const model = buildModel([...entities, ...extra], [...relationships, ...links])
  const label = to => model.edges.find(edge => edge.from === 'C' && edge.to === to).label
  assert.equal(label('W'), undefined, 'the called members are on its card')
  assert.equal(label('Q'), '參數')
})

test('parameters read as UML writes them, from either language', () => {
  assert.equal(
    parametersOf('Ns.T.M(System.Collections.Generic.Dictionary<string, int> map, int count = 1)'),
    'map: Dictionary<string, int>, count: int',
  )
  assert.equal(parametersOf('save(body: unknown, options?: {force: boolean})'), 'body: unknown, options?: {force: boolean}')
  assert.equal(parametersOf('Ns.T.M()'), '')
  assert.equal(
    parametersOf('Ns.T.M(System.Guid id, System.Threading.CancellationToken cancellationToken = default)'),
    'id: Guid',
    'a cancellation token is left out',
  )
  assert.equal(parametersOf('load(id: string, token?: CancellationToken)'), 'id: string')
})

test('a type nothing outside it refers to is possibly unreferenced, unless a framework or the runtime uses it', () => {
  const type = (id, label, data = {}) => row(id, 'type', label, {typeKind: 'class', ...data})
  const member = (id, label, data = {}) => row(id, 'member', label, {memberKind: 'method', accessibility: 'Public', ...data})
  const model = buildModel(
    [
      type('Used', 'Used'),
      member('used.go', 'go'),
      type('Caller', 'Caller'),
      member('caller.run', 'run', {entry: 'http'}),
      member('caller.read', 'peek', {reads: ['read.value']}),
      type('Lonely', 'Lonely'),
      member('lonely.self', 'self'),
      member('lonely.other', 'other'),
      type('Base', 'Base'),
      type('Child', 'Child'),
      type('Held', 'Held'),
      type('Read', 'Read'),
      member('read.value', 'value', {memberKind: 'field'}),
      type('Bean', 'Config', {annotations: ['Configuration']}),
      type('App', 'App'),
      member('app.main', 'main', {static: true}),
      row('M', 'type', 'utils', {typeKind: 'module'}),
      type('Gone', 'Gone', {}),
      type('Port', 'Port', {typeKind: 'interface'}),
      type('Adapter', 'Adapter'),
      type('Reply', 'Reply'),
      type('Shaper', 'Shaper'),
      member('shaper.shape', 'Response', {signature: 'Response()', returns: '[]Reply'}),
    ],
    [
      link('c1', 'contains', 'Used', 'used.go'),
      link('c2', 'contains', 'Caller', 'caller.run'),
      link('c3', 'contains', 'Lonely', 'lonely.self'),
      link('c4', 'contains', 'Lonely', 'lonely.other'),
      link('c5', 'contains', 'Read', 'read.value'),
      link('c6', 'contains', 'App', 'app.main'),
      link('x1', 'calls', 'caller.run', 'used.go', {order: 0}),
      link('x2', 'calls', 'lonely.self', 'lonely.other', {order: 0}),
      link('i1', 'inherits', 'Child', 'Base'),
      link('h1', 'holds', 'Caller', 'Held', {member: 'caller.run'}),
      link('h2', 'holds', 'Caller', 'Port', {member: 'caller.run'}),
      link('m1', 'implements', 'Adapter', 'Port'),
      link('c8', 'contains', 'Shaper', 'shaper.shape'),
      link('c7', 'contains', 'Caller', 'caller.read'),
    ],
  )
  assert.deepEqual(
    [...model.unusedTypes].toSorted(),
    ['Child', 'Gone', 'Lonely', 'Shaper'],
    'its own calls do not count; the others are reached or used by the runtime',
  )
  assert.deepEqual([...unreferencedTypes(new Map(), [])], [])
})

test('a line label covering a type moves where Archify suggests, then is left out if it still covers one', () => {
  const diagram = {
    relationships: [
      {id: 'r0', from: 't0', to: 't1', kind: 'association', label: 'Favorites'},
      {id: 'r1', from: 't0', to: 't2', kind: 'association', label: 'Author'},
    ],
  }
  const problem = (label, fix = '') =>
    `layout/constraint: Label "${label}" overlaps type "t2" — adjust labelDx/labelDy/labelSegment or set labelAt.${fix}`
  const moved = clearLabels(diagram, [problem('Favorites', ' Suggested fix: set labelAt [1, 2] or set labelDy 95 (below)')])
  assert.deepEqual(moved.relationships[0], {id: 'r0', from: 't0', to: 't1', kind: 'association', label: 'Favorites', labelDy: 95})
  assert.equal(moved.relationships[1].label, 'Author')
  const dropped = clearLabels(moved, [problem('Favorites', ' Suggested fix: set labelDy 40 (below)')])
  assert.deepEqual(dropped.relationships[0], {id: 'r0', from: 't0', to: 't1', kind: 'association'})
  assert.equal(clearLabels(diagram, [problem('Author')]).relationships[1].label, undefined, 'no suggestion: left out')
  assert.equal(clearLabels(diagram, ['layout/constraint: Type "t1" is outside the canvas']), undefined)
})

test("Archify draws a focus diagram with the browser's replacements for Node", async () => {
  const {compileClass} = await import('../vendor/archify/renderers/class/render-class.mjs')
  const {diagram} = focusDiagram(buildModel(entities, relationships), 'C', {comparing: true})
  const compiled = compileClass(structuredClone(diagram), {template: '', discoverFixes: false})
  compiled.validateClassDiagram()
  const svg = compiled.renderSvg()
  assert.match(svg, /data-class-ui/u)
  assert.match(svg, /data-change="added"/u)
  assert.match(svg, /AuthController/u)
  const all = focusDiagram(buildModel(entities, relationships), 'C', {allMembers: true}).diagram
  const dimmed = compileClass(structuredClone(all), {template: '', discoverFixes: false})
  dimmed.validateClassDiagram()
  assert.match(dimmed.renderSvg(), /cl-member"[^>]*style="opacity: 0\.4">_options/u, 'a private field nothing reads is drawn faintly')
})

test('an interface "implementing" another is drawn as the inheritance it is, as Archify draws realization only to an interface', () => {
  const type = (id, label, data = {}) => row(id, 'type', label, {typeKind: 'class', ...data})
  const model = buildModel(
    [
      type('Page', 'Page', {typeKind: 'interface'}),
      type('Listing', 'Listing', {typeKind: 'interface'}),
      type('Store', 'Store'),
      type('Shop', 'Shop'),
    ],
    [link('m1', 'implements', 'Page', 'Listing'), link('m2', 'implements', 'Store', 'Listing'), link('m3', 'implements', 'Shop', 'Store')],
  )
  const kinds = focusDiagram(model, 'Listing').diagram.relationships.map(each => [each.from, each.to, each.kind])
  const byLabel = new Map(focusDiagram(model, 'Listing').diagram.types.map(each => [each.id, each.name ?? each.label]))
  const named = kinds.map(([from, to, kind]) => [byLabel.get(from), byLabel.get(to), kind]).toSorted()
  assert.deepEqual(named, [
    ['Page', 'Listing', 'inheritance'],
    ['Store', 'Listing', 'realization'],
  ])
  const onClass = focusDiagram(model, 'Store').diagram.relationships.find(each => each.kind !== 'realization')
  assert.equal(onClass?.kind, 'inheritance', 'a type "implementing" a class inherits it')
})
