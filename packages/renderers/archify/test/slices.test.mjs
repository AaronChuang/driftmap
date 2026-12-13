import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  buildGraph,
  changedMembers,
  dataFlows,
  dataGroups,
  effects,
  entriesOf,
  entrySlice,
  flowTree,
  slices,
  slicesInside,
} from '../node_modules/.cache/test/slices/slice.js'
import {declarationText, declaredOf, lineDiff} from '../node_modules/.cache/test/source.js'

const entity = (id, kind, label, data = {}, status = 'unchanged') => ({id, status, item: {id, kind, label, data}})
const edge = (id, kind, from, to, data = {}, status = 'unchanged') => ({id, status, item: {id, kind, label: '', from, to, data}})

// An action calls a service through its interface; the service writes a mapped property and its call to a logger is new.
const graph = buildGraph(
  [
    entity('C', 'type', 'HomeController'),
    entity('save', 'member', 'Save', {entry: 'http', symbol: 'code:M:HomeController.Save'}),
    entity('I', 'type', 'IStore'),
    entity('iput', 'member', 'Put'),
    entity('S', 'type', 'Store'),
    entity('put', 'member', 'Put', {symbol: 'code:M:Store.Put'}),
    entity('log', 'member', 'Log', {}, 'added'),
    entity('R', 'type', 'Row'),
    entity('name', 'member', 'Name'),
    entity('F', 'type', 'Form'),
    entity('fname', 'member', 'Name'),
    entity('other', 'member', 'Other', {entry: 'http'}),
    entity('T', 'table', 'rows'),
    entity('col', 'column', 'name'),
  ],
  [
    edge('c1', 'contains', 'C', 'save'),
    edge('c2', 'contains', 'S', 'put'),
    edge('c3', 'contains', 'R', 'name'),
    edge('c4', 'contains', 'T', 'col'),
    edge('c5', 'contains', 'F', 'fname'),
    edge('k1', 'calls', 'save', 'iput', {order: 0}),
    edge('d1', 'dispatches', 'iput', 'put'),
    edge('k2', 'calls', 'put', 'log', {order: 0}, 'added'),
    edge('w1', 'writes', 'put', 'name'),
    edge('m1', 'maps', 'name', 'col'),
    edge('a1', 'assigns', 'fname', 'name', {in: 'code:M:Store.Put'}),
  ],
)

test('a change reaches the entries that call it, and only those', () => {
  const changed = changedMembers(graph)
  assert.deepEqual([...changed].toSorted(), ['log', 'put'])
  const all = slices(graph, changed)
  assert.equal(all.length, 1)
  assert.equal(all[0].entry, 'save')
  assert.ok(all[0].members.has('iput') && all[0].members.has('put') && all[0].members.has('log'))
})

test('a scope keeps the slices whose entry or changes it holds', () => {
  const all = slices(graph, changedMembers(graph))
  const ids = inside => slicesInside(all, inside).map(item => item.entry)
  assert.deepEqual(
    ids(id => id === 'save'),
    ['save'],
    'the entry inside',
  )
  assert.deepEqual(
    ids(id => id === 'put'),
    ['save'],
    'a change on its way inside, the entry outside',
  )
  assert.deepEqual(
    ids(id => id === 'name'),
    [],
    'neither inside',
  )
})

test('a slice shows its calls in order, its data and the columns it writes', () => {
  const [slice] = slices(graph, changedMembers(graph))
  const steps = flowTree(graph, slice)
  assert.deepEqual(
    steps.map(step => [step.id, step.depth, step.via]),
    [
      ['save', 0, 'root'],
      ['iput', 1, 'calls'],
      ['put', 2, 'dispatches'],
      ['log', 3, 'calls'],
    ],
  )
  assert.equal(graph.nodes.get('put').name, 'Store.Put')
  const flows = dataFlows(graph, slice)
  assert.deepEqual(
    flows.map(flow => [flow.source, flow.target, flow.in]),
    [['fname', 'name', 'put']],
  )
  const written = effects(graph, slice)
  assert.equal(written.tables[0].label, 'rows')
  assert.deepEqual(
    written.tables[0].columns.map(column => [column.label, column.by]),
    [['name', ['put']]],
  )
})

test('without changes every entry is a slice of what it calls', () => {
  const all = slices(graph, new Set())
  assert.deepEqual(all.map(slice => slice.entry).toSorted(), ['other', 'save'])
})

test('repeated calls to one callee are one step, and a call that only moved is not a change', () => {
  const moved = buildGraph(
    [
      entity('T', 'type', 'Field'),
      entity('ctor', 'member', '.ctor'),
      entity('build', 'member', 'Build', {entry: 'http'}),
      entity('next', 'member', 'Next', {}, 'added'),
    ],
    [
      edge('c1', 'contains', 'T', 'ctor'),
      edge('k1', 'calls', 'build', 'ctor', {order: 0}, 'modified'),
      edge('k2', 'calls', 'build', 'ctor', {order: 1}, 'modified'),
      edge('k3', 'calls', 'build', 'ctor', {order: 2}, 'modified'),
      edge('k4', 'calls', 'build', 'next', {order: 3}, 'added'),
    ],
  )
  assert.equal(moved.nodes.get('ctor').name, 'new Field')
  const changed = changedMembers(moved)
  assert.deepEqual([...changed].toSorted(), ['build', 'next'])
  const [slice] = slices(moved, changed)
  const steps = flowTree(moved, slice)
  assert.deepEqual(
    steps.map(step => [step.id, step.count, step.edgeStatus]),
    [
      ['build', 1, 'unchanged'],
      ['ctor', 3, 'unchanged'],
      ['next', 1, 'added'],
    ],
  )
})

test('a change most entries reach is one shared slice, and entries are listed by their own changes', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f']
  const shared = buildGraph(
    [
      ...names.map(id => entity(id, 'member', id.toUpperCase(), {entry: 'http'})),
      entity('helper', 'member', 'Helper', {}, 'modified'),
      entity('own', 'member', 'Own', {}, 'added'),
    ],
    [...names.map(id => edge(`k-${id}`, 'calls', id, 'helper', {order: 0})), edge('k-own', 'calls', 'a', 'own', {order: 1}, 'added')],
  )
  const all = slices(shared, changedMembers(shared))
  assert.deepEqual(
    all.map(slice => [slice.kind, slice.entry, [...slice.changed].toSorted()]),
    [
      ['shared', null, ['helper']],
      ['entry', 'a', ['a', 'own']],
    ],
  )
  assert.equal(all[0].entries, 6)
  assert.deepEqual(all[0].reachers, names, 'the shared slice names the entries that reach it')
  assert.ok(all[1].members.has('own'))
})

test('data flows are grouped by the type they fill, with the tables it maps to', () => {
  const [slice] = slices(graph, changedMembers(graph))
  const groups = dataGroups(graph, slice)
  assert.deepEqual(
    groups.map(group => [group.label, group.tables, group.lines.map(line => line.member)]),
    [['Row', ['rows'], ['Name']]],
  )
})

test("a member's source is kept for each version", () => {
  const versions = buildGraph(
    [
      {id: 'm', status: 'modified', item: {id: 'm', kind: 'member', label: 'M', data: {source: 'new'}, previous: {source: 'old'}}},
      entity('n', 'member', 'N', {source: 'added'}, 'added'),
    ],
    [],
  )
  assert.deepEqual(versions.nodes.get('m').source, {before: 'old', after: 'new'})
  assert.deepEqual(versions.nodes.get('n').source, {before: null, after: 'added'})
})

test('a line diff keeps common lines and marks the rest', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nx\nc'), [
    {kind: 'same', text: 'a'},
    {kind: 'removed', text: 'b'},
    {kind: 'added', text: 'x'},
    {kind: 'same', text: 'c'},
  ])
  assert.deepEqual(lineDiff(null, 'a'), [{kind: 'added', text: 'a'}])
})

test('a call that leaves the process is an effect of the member making it', () => {
  const outside = buildGraph(
    [
      entity('verify', 'member', 'Verify', {entry: 'http'}),
      entity('x1', 'external', 'GET https://sso.test/api/me', {category: 'http'}, 'added'),
    ],
    [edge('c1', 'contacts', 'verify', 'x1', {}, 'added')],
  )
  const changed = changedMembers(outside)
  assert.deepEqual([...changed], ['verify'])
  const [slice] = slices(outside, changed)
  assert.deepEqual(
    effects(outside, slice).externals.map(item => [item.label, item.category, item.by]),
    [['GET https://sso.test/api/me', 'http', ['verify']]],
  )
})

test('an outside call several members make is listed once, with each of them', () => {
  const outside = buildGraph(
    [
      entity('run', 'member', 'Run', {entry: 'http'}),
      entity('a', 'member', 'A'),
      entity('b', 'member', 'B'),
      entity('x', 'external', 'GET https://sso.test/api/{path}', {category: 'http'}),
    ],
    [edge('c1', 'calls', 'run', 'a'), edge('c2', 'calls', 'run', 'b'), edge('c3', 'contacts', 'a', 'x'), edge('c4', 'contacts', 'b', 'x')],
  )
  const [slice] = slices(outside, new Set())
  assert.deepEqual(
    effects(outside, slice).externals.map(item => [item.label, item.by.toSorted()]),
    [['GET https://sso.test/api/{path}', ['a', 'b']]],
  )
})

test('a changed data member a shown member uses is left out of the unreached slice', () => {
  const data = buildGraph(
    [
      entity('T', 'type', 'Options'),
      entity('url', 'member', 'Url', {memberKind: 'property'}, 'added'),
      entity('bound', 'member', 'Bound', {memberKind: 'property'}, 'added'),
      entity('verify', 'member', 'Verify', {entry: 'http', reads: ['url']}, 'modified'),
      entity('setup', 'member', 'Setup', {memberKind: 'method'}, 'modified'),
    ],
    [edge('c1', 'contains', 'T', 'url'), edge('c2', 'contains', 'T', 'bound')],
  )
  const all = slices(data, changedMembers(data))
  assert.deepEqual(
    all.map(slice => [slice.kind, slice.entry, [...slice.changed].toSorted(), slice.data]),
    [
      ['entry', 'verify', ['verify'], []],
      ['unreached', null, ['setup'], ['bound']],
    ],
  )
})

test('a flow goes on through reading a member that runs code', () => {
  const lazy = buildGraph(
    [
      entity('apply', 'member', 'Apply', {entry: 'http', reads: ['seq', 'plain']}),
      entity('seq', 'member', 'AppUserBoardSeq', {memberKind: 'property', reads: ['loaded']}),
      entity('loaded', 'member', '_appLoaded', {memberKind: 'field'}),
      entity('plain', 'member', 'Title', {memberKind: 'property'}),
      entity('load', 'member', 'LoadApp', {}, 'added'),
    ],
    [edge('k1', 'calls', 'loaded', 'load', {order: 0}, 'added')],
  )
  assert.deepEqual([...lazy.active].toSorted(), ['loaded', 'seq'])
  const [slice] = slices(lazy, changedMembers(lazy))
  assert.equal(slice.entry, 'apply')
  assert.deepEqual(
    flowTree(lazy, slice).map(step => [step.id, step.via]),
    [
      ['apply', 'root'],
      ['seq', 'reads'],
      ['loaded', 'reads'],
      ['load', 'calls'],
    ],
  )
})

test('any entry can be followed, with the changes on its flow marked', () => {
  assert.deepEqual(
    entriesOf(graph).map(entry => entry.name),
    ['HomeController.Save', 'Other'],
  )
  const changed = changedMembers(graph)
  const whole = entrySlice(graph, 'other', changed)
  assert.deepEqual([...whole.members], ['other'])
  assert.equal(whole.changed.size, 0)
  const save = entrySlice(graph, 'save', changed)
  assert.ok(save.members.has('log') && save.changed.has('put'))
})

test("a declaration is read by the range its evidence names, without its first line's indentation", () => {
  const evidence = [
    {kind: 'source', source: 'src/Store.cs', location: {line: 12, column: 17}},
    {kind: 'declaration', source: 'src/Store.cs', location: {line: 11, column: 5}},
    {kind: 'declaration-end', source: 'src/Store.cs', location: {line: 14, column: 6}},
  ]
  assert.deepEqual(declaredOf(evidence), {path: 'src/Store.cs', from: 11, to: 14, column: 5})
  assert.equal(declaredOf([evidence[0]]), null)
  assert.equal(declarationText('    [HttpGet]\n    void Get()\n    {\n        Run();\n    }', 5), '[HttpGet]\nvoid Get()\n{\n    Run();\n}')
  const versions = buildGraph(
    [
      {
        id: 'm',
        status: 'modified',
        item: {
          id: 'm',
          kind: 'member',
          label: 'M',
          data: {sourceHash: 'b'},
          previous: {sourceHash: 'a'},
          evidence,
          previousEvidence: evidence,
        },
      },
    ],
    [],
  )
  const node = versions.nodes.get('m')
  assert.deepEqual(node.hash, {before: 'a', after: 'b'})
  assert.equal(node.declared.before.from, 11)
})

test('an assignment names the member it happens in by its node ID', () => {
  const short = buildGraph(
    [
      entity('save', 'member', 'Save', {entry: 'http'}, 'modified'),
      entity('from', 'member', 'Name', {memberKind: 'property'}),
      entity('to', 'member', 'Title', {memberKind: 'property'}),
    ],
    [edge('a1', 'assigns', 'from', 'to', {in: 'save'})],
  )
  const [slice] = slices(short, changedMembers(short))
  assert.deepEqual(
    dataFlows(short, slice).map(flow => [flow.source, flow.target, flow.in]),
    [['from', 'to', 'save']],
  )
})

test('a page reaches a server change through the HTTP request its button sends', () => {
  const linked = buildGraph(
    [
      entity('click', 'member', 'Form.submit', {entry: 'ui', triggers: ['(click) <button>']}),
      entity('send', 'member', 'site.send'),
      entity('action', 'member', 'AuthController.Sso', {entry: 'http', route: 'api/auth/sso'}),
      entity('verify', 'member', 'Verifier.Verify', {}, 'modified'),
    ],
    [
      edge('k1', 'calls', 'click', 'send', {order: 0}),
      edge('h1', 'requests', 'send', 'action', {external: 'x'}),
      edge('k2', 'calls', 'action', 'verify', {order: 0}),
    ],
  )
  const all = slices(linked, changedMembers(linked))
  assert.deepEqual(all.map(slice => slice.entry).toSorted(), ['action', 'click'], 'the page is affected as well as the action')
  const page = all.find(slice => slice.entry === 'click')
  assert.deepEqual(
    flowTree(linked, page).map(step => [step.id, step.via]),
    [
      ['click', 'root'],
      ['send', 'calls'],
      ['action', 'requests'],
      ['verify', 'calls'],
    ],
  )
})

test('a server change many pages reach through HTTP is shared among the pages but keeps its action listed', () => {
  const pages = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
  const linked = buildGraph(
    [
      ...pages.map(id => entity(id, 'member', `Page.${id}`, {entry: 'ui'})),
      entity('send', 'member', 'site.send'),
      entity('action', 'member', 'AuthController.Sso', {entry: 'http', route: 'api/auth/sso'}),
      entity('verify', 'member', 'Verifier.Verify', {}, 'modified'),
    ],
    [
      ...pages.map(id => edge(`k-${id}`, 'calls', id, 'send', {order: 0})),
      edge('h1', 'requests', 'send', 'action', {external: 'x'}),
      edge('k2', 'calls', 'action', 'verify', {order: 0}),
    ],
  )
  const all = slices(linked, changedMembers(linked))
  assert.deepEqual(
    all.map(slice => [slice.kind, slice.entry, [...slice.changed]]),
    [
      ['shared', null, ['verify']],
      ['entry', 'action', ['verify']],
    ],
  )
  assert.deepEqual(all[0].reachers, pages, 'only the pages share it')
})
