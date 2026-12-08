import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildModel, focusDiagram, parametersOf, typesOf} from '../node_modules/.cache/test/model.js'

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
  assert.deepEqual([...model.types.keys()].sort(), ['B', 'C', 'O', 'P', 'V'], 'a stub is not a type of its own')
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
  const {diagram, typeOf, hidden} = focusDiagram(buildModel(entities, relationships), 'C', {comparing: true, allMembers: true})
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

test("Archify draws a focus diagram with the browser's replacements for Node", async () => {
  const {compileClass} = await import('../vendor/archify/renderers/class/render-class.mjs')
  const {diagram} = focusDiagram(buildModel(entities, relationships), 'C', {comparing: true})
  const compiled = compileClass(structuredClone(diagram), {template: '', discoverFixes: false})
  compiled.validateClassDiagram()
  const svg = compiled.renderSvg()
  assert.match(svg, /data-class-ui/u)
  assert.match(svg, /data-change="added"/u)
  assert.match(svg, /AuthController/u)
})
