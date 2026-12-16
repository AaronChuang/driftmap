import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSequenceModel,
  callsNothing,
  entriesThrough,
  fitParticipants,
  sequenceDiagram,
  shownDetail,
} from '../node_modules/.cache/test/sequence.js'

const row = (id, kind, label, data = {}, status = 'unchanged', ends = {}) => ({id, kind, label, data, status, ...ends})
const link = (id, kind, from, to, data = {}, status = 'unchanged') => row(id, kind, '', data, status, {from, to})

// A page's ngOnInit requests a web action, which validates within its own type, calls a store through its interface
// once and counts it twice in a row, contacts an outside service and runs a statement.
const entities = [
  row('Page', 'type', 'HomePage', {project: 'web/tsconfig.app.json'}),
  row('page.init', 'member', 'ngOnInit', {memberKind: 'method', entry: 'ui', triggers: ['ngOnInit']}),
  row('Ctl', 'type', 'AuthController', {project: 'src/Web/Web.csproj'}),
  row('ctl.login', 'member', 'Login', {memberKind: 'method', entry: 'http', route: 'api/auth/login', httpMethod: 'POST'}),
  row('ctl.check', 'member', 'Check', {memberKind: 'method'}, 'added'),
  row('IStore', 'type', 'IStore', {typeKind: 'interface', project: 'src/Web/Web.csproj'}),
  row('istore.put', 'member', 'Put', {memberKind: 'method'}),
  row('Store', 'type', 'DirectoryProvisioningServiceStore', {project: 'src/Web/Web.csproj'}),
  row('store.put', 'member', 'Put', {memberKind: 'method'}),
  row('store.count', 'member', 'Count', {memberKind: 'method'}),
  row('http', 'external', 'POST https://site/api/auth/login', {category: 'http'}),
  row('verify', 'external', 'GET https://verify', {category: 'http'}),
  row('sql', 'sql', 'SELECT Id FROM dbo.Users WHERE Id = @id'),
  row('Lonely', 'type', 'Lonely', {}),
  row('lonely.run', 'member', 'ExecuteAsync', {memberKind: 'method', entry: 'background'}),
]
const relationships = [
  link('c1', 'contains', 'Page', 'page.init'),
  link('c2', 'contains', 'Ctl', 'ctl.login'),
  link('c3', 'contains', 'Ctl', 'ctl.check', {}, 'added'),
  link('c4', 'contains', 'IStore', 'istore.put'),
  link('c5', 'contains', 'Store', 'store.put'),
  link('c6', 'contains', 'Lonely', 'lonely.run'),
  link('c7', 'contains', 'Store', 'store.count'),
  link('r1', 'requests', 'page.init', 'ctl.login', {external: 'http'}),
  link('k1', 'contacts', 'page.init', 'http'),
  link('a1', 'calls', 'ctl.login', 'ctl.check', {order: 0}, 'added'),
  link('a2', 'calls', 'ctl.check', 'istore.put', {order: 0}, 'added'),
  link('a3', 'calls', 'ctl.login', 'store.count', {order: 1}),
  link('a4', 'calls', 'ctl.login', 'store.count', {order: 2}),
  link('d1', 'dispatches', 'istore.put', 'store.put'),
  link('k2', 'contacts', 'store.put', 'verify'),
  link('s1', 'runs', 'ctl.login', 'sql'),
]

test('entries list a flow that reaches a change first, with its route or trigger', () => {
  const model = buildSequenceModel(entities, relationships, true)
  assert.deepEqual(
    model.entries.map(entry => [entry.ownerLabel, entry.label, entry.kind, entry.detail ?? null, entry.changed]),
    [
      ['AuthController', 'Login', 'http', 'POST api/auth/login', true],
      ['HomePage', 'ngOnInit', 'ui', 'ngOnInit', true],
      ['Lonely', 'ExecuteAsync', 'background', null, false],
    ],
  )
})

test('a gRPC method a server serves is an entry, after web actions, with its RPC', () => {
  const served = [
    ...entities,
    row('Brain', 'type', 'BrainServicer', {}),
    row('brain.submit', 'member', 'SubmitTask', {memberKind: 'method', entry: 'grpc', rpc: 'fibon.BrainService/SubmitTask'}),
  ]
  const model = buildSequenceModel(served, [...relationships, link('c8', 'contains', 'Brain', 'brain.submit')], false)
  assert.deepEqual(
    model.entries.map(entry => [entry.label, entry.kind, entry.detail ?? null]),
    [
      ['Login', 'http', 'POST api/auth/login'],
      ['SubmitTask', 'grpc', 'fibon.BrainService/SubmitTask'],
      ['ExecuteAsync', 'background', null],
      ['ngOnInit', 'ui', 'ngOnInit'],
    ],
  )
})

test("an entry's detail is left out beside a name that already says it", () => {
  assert.equal(shownDetail({label: 'GET /api/v1/orders/{id}', detail: 'GET api/v1/orders/{id}'}), undefined)
  assert.equal(shownDetail({label: 'Login', detail: 'POST api/auth/login'}), 'POST api/auth/login')
  assert.equal(shownDetail({label: 'ngOnInit', detail: undefined}), undefined)
})

test('a flow draws its calls between types in order, through implementations, with repeats folded', () => {
  const model = buildSequenceModel(entities, relationships, true)
  const {diagram, typeOf, truncated} = sequenceDiagram(model, 'page.init', {comparing: true})
  const name = Object.fromEntries(diagram.participants.map(each => [each.id, each.label]))
  assert.deepEqual(
    diagram.messages.map(each => [name[each.from], name[each.to], each.label, each.variant ?? null, each.change ?? null]),
    [
      ['HomePage', 'AuthController', 'HTTP Login', 'emphasis', null],
      ['AuthController', 'DirectoryProvisioningServiceStore', 'Put()', null, 'added'],
      ['DirectoryProvisioningServiceStore', '外部服務', 'GET https://verify', 'dashed', null],
      ['AuthController', 'DirectoryProvisioningServiceStore', 'Count() ×2', null, null],
      ['AuthController', '資料庫', 'SELECT … dbo.Users', null, null],
    ],
    'the request stands for the outside call it makes; the call within AuthController draws none of its own',
  )
  assert.equal(diagram.participants.find(each => each.label === 'AuthController').change, 'modified')
  assert.equal(diagram.participants[0].emphasis, 'primary')
  assert.equal(
    typeOf.get(diagram.participants.find(each => each.label === 'IStore')?.id ?? ''),
    undefined,
    'an interface with one implementation is passed through',
  )
  assert.equal(truncated, false)
  assert.ok(diagram.messages.every((each, index) => index === 0 || each.y > diagram.messages[index - 1].y))
})

test('a flow can start from any method, not only an entry', () => {
  const model = buildSequenceModel(entities, relationships, true)
  assert.ok(!model.entries.some(each => each.id === 'ctl.check'))
  const {diagram} = sequenceDiagram(model, 'ctl.check', {comparing: true})
  const name = Object.fromEntries(diagram.participants.map(each => [each.id, each.label]))
  assert.deepEqual(
    diagram.messages.map(each => [name[each.from], name[each.to], each.label]),
    [
      ['AuthController', 'DirectoryProvisioningServiceStore', 'Put()'],
      ['DirectoryProvisioningServiceStore', '外部服務', 'GET https://verify'],
    ],
  )
})

test('a flow stops at its limit and says so', () => {
  const model = buildSequenceModel(entities, relationships, false)
  assert.equal(sequenceDiagram(model, 'page.init', {limit: 2}).truncated, true)
  assert.equal(sequenceDiagram(model, 'lonely.run').diagram.messages.length, 0)
})

test('Archify draws a flow, with names too long for their boxes shortened', async () => {
  const {renderSequence} = await import('../vendor/archify/renderers/sequence/render-sequence.mjs')
  const model = buildSequenceModel(entities, relationships, true)
  const {diagram} = sequenceDiagram(model, 'page.init', {comparing: true})
  diagram.participants[1].label = 'AnExceedinglyLongControllerNameThatCannotFit'
  let attempts = 0
  const svg = fitParticipants(diagram, each => {
    attempts++
    return renderSequence(each, {discoverFixes: false})
  })
  assert.ok(attempts > 1)
  assert.match(svg, /AnExceedinglyLong[^<"]*…/u)
  assert.match(svg, /data-change="added"/u)
})

test('by default a data object created and a utility class called are noted under the message they happen in', () => {
  const extra = [
    row('Info', 'type', 'AttachmentInfo', {typeKind: 'record class'}),
    row('info.new', 'member', '.ctor', {memberKind: 'constructor'}),
    row('Log', 'type', 'LogText', {typeKind: 'class', static: true}),
    row('log.clean', 'member', 'Clean', {memberKind: 'method', static: true}),
  ]
  const links = [
    link('ci', 'contains', 'Info', 'info.new'),
    link('cl', 'contains', 'Log', 'log.clean'),
    link('n1', 'calls', 'store.count', 'info.new', {order: 0}),
    link('n2', 'calls', 'store.count', 'log.clean', {order: 1}),
    link('n3', 'calls', 'store.count', 'log.clean', {order: 2}),
    link('n4', 'calls', 'ctl.login', 'log.clean', {order: 9}),
  ]
  const model = buildSequenceModel([...entities, ...extra], [...relationships, ...links], false)
  const folded = sequenceDiagram(model, 'ctl.login')
  assert.deepEqual(
    folded.reached.map(each => [each.label, each.role, each.shown]),
    [
      ['DirectoryProvisioningServiceStore', 'actor', true],
      ['外部服務', 'external', true],
      ['AttachmentInfo', 'data', false],
      ['LogText', 'utility', false],
      ['資料庫', 'store', true],
    ],
    'the entry type is always drawn, so it is not offered',
  )
  assert.ok(!folded.diagram.participants.some(each => ['AttachmentInfo', 'LogText'].includes(each.label)))
  const notes = Object.fromEntries(folded.diagram.messages.filter(each => each.note).map(each => [each.label, each.note]))
  // The entry's own call to LogText comes after its second Count(), before its statement: on the last message it sent.
  assert.deepEqual(notes, {'Count() ×2': '建立 AttachmentInfo ×2 · LogText.Clean() ×5'})
  const ys = folded.diagram.messages.map(each => each.y)
  assert.ok(ys.at(-1) - ys.at(-2) > 34, 'a note makes room under its message')
  const unfolded = sequenceDiagram(model, 'ctl.login', {shows: () => true})
  assert.ok(unfolded.diagram.participants.some(each => each.label === 'LogText'))
})

test("a hidden participant's own calls are drawn from the participant that called it", () => {
  const model = buildSequenceModel(entities, relationships, false)
  const {diagram, reached} = sequenceDiagram(model, 'page.init', {shows: key => key !== 'Store'})
  const name = Object.fromEntries(diagram.participants.map(each => [each.id, each.label]))
  assert.deepEqual(
    diagram.messages.map(each => [name[each.from], name[each.to], each.label, each.note ?? null]),
    [
      [
        'HomePage',
        'AuthController',
        'HTTP Login',
        'DirectoryProvisioningServiceStore.Put() · DirectoryProvisioningServiceStore.Count() ×2',
      ],
      ['AuthController', '外部服務', 'GET https://verify', null],
      ['AuthController', '資料庫', 'SELECT … dbo.Users', null],
    ],
  )
  assert.equal(reached.find(each => each.key === 'Store').shown, false)
  assert.ok(!reached.some(each => each.key === 'Ctl'), 'a web action a request reaches is always drawn')
})

test('an entry passes through every type its flow reaches, through requests and implementations', () => {
  const model = buildSequenceModel(entities, relationships, true)
  const through = entriesThrough(model)
  const names = type => (through.get(type) ?? []).map(entry => entry.label).toSorted()
  assert.deepEqual(names('Store'), ['Login', 'ngOnInit'])
  assert.deepEqual(names('IStore'), ['Login', 'ngOnInit'])
  assert.deepEqual(names('Page'), ['ngOnInit'])
  assert.deepEqual(names('Lonely'), ['ExecuteAsync'])
})

test('an entry whose flow stays in its own type calls nothing', () => {
  const model = buildSequenceModel(entities, relationships, true)
  assert.equal(callsNothing(model, 'lonely.run'), true)
  assert.equal(callsNothing(model, 'ctl.login'), false, 'it calls a store, an outside service and the database')
})
