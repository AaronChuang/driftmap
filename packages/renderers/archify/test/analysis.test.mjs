import {test} from 'node:test'
import assert from 'node:assert/strict'
import {analyze, viaOf} from '../node_modules/.cache/test/analysis.js'
import {pairInterface} from '../node_modules/.cache/test/analysis-change.js'
import {cyclesOf} from '../node_modules/.cache/test/cycles.js'
import {analysisCount, cycleTally, dependencyTally} from '../node_modules/.cache/test/analysis-tally.js'
import {findingsOf, shownFinding, stepsOf, thinnestStep, viewShown} from '../node_modules/.cache/test/analysis-findings.js'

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
  const at = level => compared.cycleChanges.filter(each => each.level === level)
  assert.deepEqual(
    at('type').map(each => [each.status, each.cycle.path]),
    [['added', ['Ctl', 'Svc', 'Repo']]],
  )
  assert.deepEqual(at('method'), [], 'the recursion was there before')
  assert.deepEqual(
    compared.grown.map(method => [method.id, method.linesBefore, method.lines]),
    [['ctl.run', 40, 80]],
  )
  assert.deepEqual(
    compared.newDependencies.map(link => [link.from, link.to]),
    [['data\nData', 'web\nWeb.Controllers']],
  )
})

// A cycle that took in a third type, one whose dependency back was removed, and so a namespace dependency gone.
const uses = (from, to, status = 'unchanged') => ({from, to, kind: 'dependency', status})
const changing = {
  code: {
    types: new Map([type('A'), type('B'), type('E'), type('C'), type('D')]),
    edges: [uses('A', 'B'), uses('B', 'A'), uses('B', 'E', 'added'), uses('E', 'A', 'added'), uses('C', 'D', 'removed'), uses('D', 'C')],
  },
  places: new Map([
    ['A', {project: 'p', namespace: 'One'}],
    ['B', {project: 'p', namespace: 'One'}],
    ['E', {project: 'p', namespace: 'One'}],
    ['C', {project: 'p', namespace: 'Two'}],
    ['D', {project: 'p', namespace: 'Three'}],
  ]),
  calls: new Map(),
  owner: new Map(),
  entities: new Set(),
}

test("a comparison tells a cycle that changed with the before's, one it resolved, and the dependencies it removed", () => {
  const compared = analyze(changing, true, order)
  const types = compared.cycleChanges.filter(each => each.level === 'type')
  assert.deepEqual(
    types.map(each => [each.status, each.cycle.members, each.before?.members]),
    [
      ['modified', ['A', 'B', 'E'], ['A', 'B']],
      ['removed', ['C', 'D'], undefined],
    ],
  )
  assert.deepEqual(
    compared.droppedDependencies.map(link => [link.from, link.to]),
    [['p\nTwo', 'p\nThree']],
  )
  assert.deepEqual(compared.newDependencies, [])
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
  assert.deepEqual(
    now.busiest.map(method => method.id),
    ['ctl.run', 'svc.loop'],
    'methods calling as many are ranked longer first',
  )
  assert.equal(now.methods.long, 1)
  assert.equal(now.methods.measured, 2, 'both methods are located')
})

test("the summary and the tab bar count a comparison's cycles and namespace dependencies as the analysis tells them", () => {
  const compared = analyze(changing, true, order)
  // The cycle between C and D goes, and with it the one between their namespaces.
  assert.deepEqual(cycleTally(compared), {added: 0, modified: 1, removed: 2, total: 1})
  assert.deepEqual(dependencyTally(compared), {added: 0, modified: 0, removed: 1, total: 1})
  assert.deepEqual(analysisCount(compared), {total: 1, changed: 3})
})

test('methods an extractor does not locate are counted, and not taken for short ones', () => {
  const unlocated = {
    ...source,
    code: {
      ...source.code,
      types: new Map([type('Svc', [{id: 'svc.loop', label: 'svc.loop', status: 'unchanged', data: {memberKind: 'method'}}])]),
    },
  }
  const now = analyze(unlocated, false, order)
  assert.deepEqual(now.methods, {count: 1, measured: 0, long: 0, branched: 0, complex: 0})
  assert.deepEqual(now.longest, [])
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

test("the project's findings open on its overview, then its cycles between modules, couplings, sizes and finer cycles", () => {
  const groups = findingsOf(analyze(source, false, order), 'project', false)
  assert.deepEqual(
    groups.map(group => group.key),
    ['overview', 'cycles', 'coupling', 'size', 'finer'],
    'no entities without tables, and no group without findings',
  )
  assert.deepEqual(
    groups[1].findings.map(finding => finding.level),
    ['project', 'namespace'],
  )
  assert.deepEqual(
    groups[2].findings.map(finding => finding.kind),
    ['hubs', 'modules', 'dependent', 'depended'],
  )
  assert.deepEqual(
    groups[4].findings.map(finding => finding.level),
    ['type', 'method'],
  )
})

test("a change's findings: its overview, then the structure it changed, cycles level by level, widest first", () => {
  const groups = findingsOf(analyze(changing, true, order), 'change', false)
  assert.deepEqual(
    groups.map(group => group.key),
    ['overview', 'structure'],
    'nothing touched, grew or changed an interface here, so those groups are left out',
  )
  const [links, ...cycles] = groups[1].findings
  assert.equal(links.kind, 'links')
  assert.deepEqual(
    cycles.map(finding => [finding.level, finding.change]),
    [
      ['namespace', 'removed'],
      ['type', 'modified'],
      ['type', 'removed'],
    ],
    'only the cycles it changed: the namespaces whose dependency back went, the one that took a type in, the one resolved',
  )
  assert.deepEqual(cycles[1].before.members, ['A', 'B'])
  assert.equal(viewShown(true, null), 'change', 'a comparison opens on what it changed')
  assert.equal(viewShown(false, 'change'), 'project', 'a single revision has only the project')
})

test('the finding shown is the one chosen while the view has it, else its overview', () => {
  const groups = findingsOf(analyze(source, false, order), 'project', false)
  assert.equal(shownFinding(groups, 'longest').id, 'longest')
  assert.equal(shownFinding(groups, 'gone').id, 'overview')
  assert.equal(shownFinding(groups, null).id, 'overview')
  assert.equal(shownFinding([], null), undefined)
})

const controllers = 'web\nWeb.Controllers'
const services = 'web\nWeb.Services'
const data = 'data\nData'

test('each namespace is a module with its couplings, its reach and its size; the hubs are depended on and depending', () => {
  const now = analyze(source, false, order)
  assert.deepEqual(
    now.modules.map(each => [each.key, each.ca, each.ce, each.reach, each.types, each.members]).toSorted(),
    [
      [data, 1, 1, 2, 1, 0],
      [controllers, 1, 1, 2, 1, 1],
      [services, 1, 1, 2, 1, 1],
    ],
    'around a cycle of three, each reaches the other two',
  )
  assert.equal(now.hubs.length, 3)
  for (const each of now.modules) assert.ok(each.instability >= 0 && each.instability <= 1)
})

test("a change's scale, spread, reach and interfaces: files, types and members, the namespaces touched and depending", () => {
  const changedType = (id, status, members, evidence) => [id, {id, label: id, status, data: {}, members, changed: true, evidence}]
  const touching = {
    ...source,
    code: {
      edges: source.code.edges,
      types: new Map([
        changedType(
          'Ctl',
          'modified',
          [
            {
              id: 'ctl.run',
              label: 'run',
              status: 'modified',
              data: {accessibility: 'Public', signature: 'run(a)'},
              before: {data: {accessibility: 'Public', signature: 'run()'}},
              evidence: declared(1, 80),
            },
          ],
          declared(1, 90),
        ),
        type('Svc'),
        changedType('Repo', 'added', [{id: 'repo.get', label: 'get', status: 'added', data: {accessibility: 'Public'}}]),
      ]),
    },
    tables: [
      {
        id: 'orders',
        label: 'Orders',
        status: 'unchanged',
        changed: true,
        columns: [
          {label: 'Total', status: 'modified', type: 'decimal', previousType: 'int'},
          {label: 'Id', status: 'unchanged', type: 'int'},
        ],
      },
    ],
  }
  const {change} = analyze(touching, true, order)
  assert.equal(change.files, 1, 'one file declares what changed; the new type says none')
  assert.deepEqual(change.types, {added: 1, modified: 1, removed: 0})
  assert.deepEqual(change.members, {added: 1, modified: 1, removed: 0})
  assert.deepEqual(change.touched.map(each => each.key).toSorted(), [data, controllers].toSorted())
  assert.equal(change.projects, 2)
  assert.deepEqual(change.impact, [services], 'the services depend on the data, which changed')
  assert.deepEqual(
    change.api.map(each => [each.member, each.status, each.before, each.signature]),
    [['ctl.run', 'modified', 'run()', 'run(a)']],
    "a new type's members come with it: no change of their own, and the type is not public here",
  )
  assert.deepEqual(
    change.schema.map(table => [table.label, table.status, table.columns.map(column => [column.label, column.before, column.type])]),
    [['Orders', 'modified', [['Total', 'int', 'decimal']]]],
  )
})

test("a cycle's steps say what each comes from, and the thinnest is where breaking it starts", () => {
  const edge = (from, to) => ({from, to, kind: 'dependency', status: 'unchanged'})
  const via = from => (from === 'web' ? [edge('A', 'B'), edge('C', 'D'), edge('E', 'F')] : [edge('G', 'H')])
  const steps = stepsOf({path: ['web', 'data'], members: ['data', 'web']}, via)
  assert.deepEqual(
    steps.map(step => [step.from, step.to, step.edges.length]),
    [
      ['web', 'data', 3],
      ['data', 'web', 1],
    ],
  )
  assert.equal(thinnestStep(steps), 1)
  const even = stepsOf({path: ['a', 'b'], members: ['a', 'b']}, () => [edge('A', 'B')])
  assert.equal(thinnestStep(even), undefined, 'among steps of the same weight none is the place to start')
  assert.equal(thinnestStep(stepsOf({path: ['a'], members: ['a']}, () => [])), undefined)
})

test('a public member removed and one of its type and name added are one member re-signed, its signature before and after', () => {
  const paired = pairInterface([
    {member: 'old', label: 'List', owner: 'Admin', status: 'removed', signature: 'List()'},
    {member: 'new', label: 'List', owner: 'Admin', status: 'added', signature: 'List(int page)'},
    {member: 'gone', label: 'Drop', owner: 'Admin', status: 'removed', signature: 'Drop()'},
    {owner: 'Page', status: 'added'},
  ])
  assert.deepEqual(
    paired.map(each => [each.member ?? each.owner, each.status, each.before, each.signature]),
    [
      ['new', 'modified', 'List()', 'List(int page)'],
      ['gone', 'removed', undefined, 'Drop()'],
      ['Page', 'added', undefined, undefined],
    ],
  )
})

test('a method whose signature changed is one method re-signed, grown against the one it replaced', () => {
  const save = (id, status, lines) => ({...member(id, status, lines), label: 'Save'})
  const resigned = {
    ...source,
    code: {...source.code, types: new Map([type('Ctl', [save('ctl.save(a)', 'removed', 40), save('ctl.save(a,b)', 'added', 90)])])},
    calls: new Map(),
    owner: new Map([
      ['ctl.save(a)', 'Ctl'],
      ['ctl.save(a,b)', 'Ctl'],
    ]),
  }
  assert.deepEqual(
    analyze(resigned, true, order).grown.map(method => [method.id, method.status, method.linesBefore, method.lines]),
    [['ctl.save(a,b)', 'resigned', 40, 90]],
    'not a new method and a removed one',
  )
})

test('methods are ranked by the ways through them, and one gaining paths grew', () => {
  const method = (id, branches, before) => ({
    id,
    label: id,
    status: before === undefined ? 'added' : 'modified',
    data: {memberKind: 'method', branches},
    ...(before === undefined ? {} : {before: {data: {memberKind: 'method', branches: before}}}),
  })
  const branching = {
    ...source,
    code: {...source.code, types: new Map([type('Svc', [method('svc.plain', 2, 2), method('svc.knot', 12, 6), method('svc.new', 10)])])},
  }
  const now = analyze(branching, false, order)
  assert.deepEqual(
    now.complex.map(each => [each.id, each.branches]),
    [
      ['svc.knot', 12],
      ['svc.new', 10],
      ['svc.plain', 2],
    ],
  )
  assert.deepEqual([now.methods.branched, now.methods.complex], [3, 2])
  const compared = analyze(branching, true, order)
  assert.deepEqual(
    compared.grown.map(each => [each.id, each.branchesBefore, each.branches]),
    [
      ['svc.knot', 6, 12],
      ['svc.new', undefined, 10],
    ],
    'six more paths grew it, and a new method is told for being complex already',
  )
})
