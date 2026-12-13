import {test} from 'node:test'
import assert from 'node:assert/strict'
import {analyze, viaOf} from '../node_modules/.cache/test/analysis.js'
import {cyclesOf} from '../node_modules/.cache/test/cycles.js'

const order = (a, b) => a.localeCompare(b)
const graph = edges => {
  const map = new Map()
  for (const [from, to] of edges) {
    map.set(from, (map.get(from) ?? new Set()).add(to))
    if (!map.has(to)) map.set(to, new Set())
  }
  return map
}

test('a cycle is told by a shortest way around it, with every node its set holds', () => {
  const cycles = cyclesOf(
    graph([
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'A'],
      ['C', 'D'],
      ['D', 'B'],
      ['E', 'A'],
    ]),
    order,
  )
  assert.equal(cycles.length, 1)
  assert.deepEqual(cycles[0].path, ['A', 'B', 'C'])
  assert.deepEqual(cycles[0].members, ['A', 'B', 'C', 'D'])
})

test('a node depending on itself is a cycle, and a chain is none', () => {
  assert.deepEqual(
    cyclesOf(graph([['run', 'run']]), order).map(cycle => cycle.path),
    [['run']],
  )
  assert.deepEqual(
    cyclesOf(
      graph([
        ['A', 'B'],
        ['B', 'C'],
      ]),
      order,
    ),
    [],
  )
})

// Two projects whose types depend on each other's, a method calling itself, and a comparison that added a dependency.
const declared = (from, to) => [
  {kind: 'declaration', source: 'a.cs', location: {line: from}},
  {kind: 'declaration-end', source: 'a.cs', location: {line: to}},
]
const member = (id, status, lines, linesBefore) => ({
  id,
  label: id,
  status,
  data: {memberKind: 'method'},
  evidence: declared(1, lines),
  ...(linesBefore ? {before: {data: {}, evidence: declared(1, linesBefore)}} : {}),
})
const type = (id, members = []) => [id, {id, label: id, status: 'unchanged', data: {}, members, changed: false}]
const source = {
  code: {
    types: new Map([
      type('Ctl', [member('ctl.run', 'modified', 80, 40)]),
      type('Svc', [member('svc.loop', 'unchanged', 10)]),
      type('Repo'),
    ]),
    edges: [
      {from: 'Ctl', to: 'Svc', kind: 'dependency', status: 'unchanged'},
      {from: 'Svc', to: 'Repo', kind: 'association', status: 'unchanged'},
      {from: 'Repo', to: 'Ctl', kind: 'dependency', status: 'added'},
    ],
  },
  places: new Map([
    ['Ctl', {project: 'web', namespace: 'Web.Controllers'}],
    ['Svc', {project: 'web', namespace: 'Web.Services'}],
    ['Repo', {project: 'data', namespace: 'Data'}],
  ]),
  calls: new Map([
    ['svc.loop', [{to: 'svc.loop', kind: 'calls', status: 'unchanged'}]],
    ['ctl.run', [{to: 'svc.loop', kind: 'calls', status: 'unchanged'}]],
  ]),
  owner: new Map([
    ['ctl.run', 'Ctl'],
    ['svc.loop', 'Svc'],
  ]),
  entities: new Set(),
}

test('cycles are found at each level, the projects and namespaces of the types', () => {
  const now = analyze(source, false, order)
  assert.deepEqual(now.cycles.type[0].path, ['Ctl', 'Svc', 'Repo'])
  assert.deepEqual(now.cycles.project[0].members, ['data', 'web'])
  assert.equal(now.cycles.namespace[0].members.length, 3)
  assert.deepEqual(now.cycles.method[0].path, ['svc.loop'])
})

test('a comparison tells the cycles its change added, the methods that grew and the new namespace dependencies', () => {
  const compared = analyze(source, true, order)
  assert.deepEqual(
    compared.introduced.type.map(cycle => cycle.path),
    [['Ctl', 'Svc', 'Repo']],
  )
  assert.deepEqual(compared.introduced.method, [], 'the recursion was there before')
  assert.deepEqual(
    compared.grown.map(method => [method.id, method.linesBefore, method.lines]),
    [['ctl.run', 40, 80]],
  )
  assert.deepEqual(
    compared.newDependencies.map(link => [link.from, link.to]),
    [['data\nData', 'web\nWeb.Controllers']],
  )
})

test('types are ranked by their members and couplings, namespaces by how unstable what others depend on is', () => {
  const now = analyze(source, false, order)
  assert.deepEqual(
    now.depended.map(each => [each.id, each.fanIn]),
    [
      ['Ctl', 1],
      ['Svc', 1],
      ['Repo', 1],
    ],
  )
  assert.equal(now.longest[0].id, 'ctl.run')
  assert.equal(now.methods.long, 1)
  for (const each of now.namespaces) assert.ok(each.instability >= 0 && each.instability <= 1)
})

test('each step of a cycle between projects is told by the type relationships it comes from', () => {
  assert.deepEqual(
    viaOf(source, 'project', 'web', 'data').map(edge => [edge.from, edge.to, edge.kind]),
    [['Svc', 'Repo', 'association']],
  )
  assert.deepEqual(viaOf(source, 'namespace', 'web\nWeb.Controllers', 'web\nWeb.Services').length, 1)
})

test("entities navigating to each other are a cycle of their own, not one of the types'", () => {
  const navigating = {
    ...source,
    code: {
      types: new Map([type('Account'), type('Log'), type('Svc')]),
      edges: [
        {from: 'Account', to: 'Log', kind: 'association', status: 'unchanged'},
        {from: 'Log', to: 'Account', kind: 'association', status: 'unchanged'},
        {from: 'Svc', to: 'Account', kind: 'dependency', status: 'unchanged'},
      ],
    },
    entities: new Set(['Account', 'Log']),
  }
  const now = analyze(navigating, false, order)
  assert.deepEqual(now.cycles.type, [])
  assert.deepEqual(
    now.cycles.entity.map(cycle => cycle.path),
    [['Account', 'Log']],
  )
})
