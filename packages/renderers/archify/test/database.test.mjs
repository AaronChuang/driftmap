import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildSequenceModel} from '../node_modules/.cache/test/sequence.js'
import {buildDatabaseModel, erdDiagram, fitErd} from '../node_modules/.cache/test/database.js'
import {dataflowDiagram, entriesWriting, entriesWritingTable, fitDataflow, movementsOf} from '../node_modules/.cache/test/dataflow.js'

const row = (id, kind, label, data = {}, status = 'unchanged', ends = {}) => ({id, kind, label, data, status, ...ends})
const link = (id, kind, from, to, data = {}, status = 'unchanged') => row(id, kind, '', data, status, {from, to})

// An admin action saves a check-in: its DTO's name goes into the entity, which is added and mapped to its table; the
// check-in table refers to the invite table by an optional foreign key.
const entities = [
  row('Ctl', 'type', 'AdminController', {project: 'Web.csproj'}),
  row('ctl.create', 'member', 'Create', {memberKind: 'method', entry: 'http', route: 'api/checkin', httpMethod: 'POST'}),
  row('Svc', 'type', 'CheckinService', {project: 'Web.csproj'}),
  row('svc.save', 'member', 'Save', {memberKind: 'method'}),
  row('Dto', 'type', 'CheckinDto', {project: 'Web.csproj'}),
  row('dto.name', 'member', 'Name', {memberKind: 'property'}),
  row('Checkin', 'type', 'CheckinRecord', {project: 'Web.csproj'}),
  row('checkin.name', 'member', 'Name', {memberKind: 'property'}, 'modified'),
  row('Invites', 'table', 'Invites', {context: 'ShopDbContext'}),
  row('invites.id', 'column', 'Id', {type: 'uniqueidentifier', primaryKey: true}),
  row('Checkins', 'table', 'Checkins', {context: 'ShopDbContext'}),
  row('checkins.id', 'column', 'Id', {type: 'bigint', primaryKey: true}),
  row('checkins.invite', 'column', 'InviteId', {type: 'uniqueidentifier', nullable: true}),
  row('checkins.name', 'column', 'Name', {type: 'nvarchar(64)'}, 'modified'),
  row('checkins.note', 'column', 'Note', {type: 'nvarchar(200)'}),
]
const relationships = [
  link('c1', 'contains', 'Ctl', 'ctl.create'),
  link('c2', 'contains', 'Svc', 'svc.save'),
  link('c3', 'contains', 'Dto', 'dto.name'),
  link('c4', 'contains', 'Checkin', 'checkin.name'),
  link('c5', 'contains', 'Invites', 'invites.id'),
  link('c6', 'contains', 'Checkins', 'checkins.id'),
  link('c7', 'contains', 'Checkins', 'checkins.invite'),
  link('c8', 'contains', 'Checkins', 'checkins.name'),
  link('c9', 'contains', 'Checkins', 'checkins.note'),
  link('k1', 'calls', 'ctl.create', 'svc.save', {order: 0}),
  link('a1', 'assigns', 'dto.name', 'checkin.name', {in: 'svc.save'}, 'modified'),
  link('w1', 'writes', 'svc.save', 'checkin.name'),
  link('p1', 'persists', 'svc.save', 'Checkin', {operation: 'Add'}),
  link('m1', 'maps', 'checkin.name', 'checkins.name'),
  link('f1', 'relation', 'Checkins', 'Invites', {columns: ['InviteId'], principalColumns: ['Id']}),
]

test('the database model joins tables, columns, keys and the types mapped to them', () => {
  const database = buildDatabaseModel(entities, relationships)
  assert.deepEqual(
    database.relations.map(each => [each.from, each.to, each.optional, each.identifying]),
    [['Checkins', 'Invites', true, false]],
  )
  assert.deepEqual([...database.tablesOfType.get('Checkin')], ['Checkins'])
  assert.deepEqual([...database.typesOfTable.get('Checkins')], ['Checkin'])
  assert.equal(database.tables.get('Checkins').changed, true)
  assert.equal(database.tables.get('Invites').changed, false)
})

test('an ERD centres one table between the tables it refers to and the tables that refer to it', () => {
  const database = buildDatabaseModel(entities, relationships)
  const {diagram, tableOf} = erdDiagram(database, 'Checkins', {comparing: true})
  const byTable = id => diagram.entities.find(each => tableOf.get(each.id) === id)
  assert.equal(byTable('Invites').row, 0, 'the referenced table stands above')
  assert.equal(byTable('Checkins').row, 1)
  assert.deepEqual(
    byTable('Checkins').attributes.map(each => [each.name, each.key ?? null, each.references ?? null, each.change ?? null]),
    [
      ['Id', 'pk', null, null],
      ['InviteId', 'fk', `${byTable('Invites').id}.Id`, null],
      ['Name', null, null, 'modified'],
      ['Note', null, null, null],
    ],
  )
  assert.deepEqual(
    diagram.relationships.map(each => [each.fromCardinality, each.toCardinality, each.toOptional, each.identifying]),
    [['many', 'one', true, false]],
  )
})

test('the overview shows key columns and changed ones, and a crowded table in full', () => {
  const database = buildDatabaseModel(entities, relationships)
  const compact = erdDiagram(database, null, {comparing: true}).diagram
  assert.deepEqual(
    compact.entities.find(each => each.label === 'Checkins').attributes.map(each => each.name),
    ['Id', 'InviteId', 'Name'],
  )
  let calls = 0
  const {drawn} = fitErd(
    expanded => erdDiagram(database, null, {expanded}),
    diagram => {
      if (calls++ === 0) {
        const card = diagram.entities.find(each => each.label === 'Checkins').id
        throw Object.assign(new Error('crowded'), {archifyDiagnostics: [{code: 'layout/marker-capacity', evidence: {entity: card}}]})
      }
      return '<svg/>'
    },
  )
  assert.equal(drawn.diagram.entities.find(each => each.label === 'Checkins').attributes.length, 4, 'the crowded table shows every column')
})

test('a line routed through another table is left out, and a table’s key to itself is drawn as no line', () => {
  const selfReferring = [
    ...relationships,
    link('f2', 'relation', 'Checkins', 'Checkins', {columns: ['InviteId'], principalColumns: ['Id']}),
  ]
  const database = buildDatabaseModel(entities, selfReferring)
  assert.equal(erdDiagram(database, null).diagram.relationships.length, 1, 'only the key to another table is a line')
  let calls = 0
  const fitted = fitErd(
    expanded => erdDiagram(database, null, {expanded}),
    diagram => {
      if (calls++ === 0) {
        const message = `[clean-flow/edge-through-node] erd relationships[0] id "${diagram.relationships[0].id}" crosses entity "t9"`
        throw Object.assign(new Error('blocked'), {archifyDiagnostics: [{code: 'layout/constraint', message}]})
      }
      return '<svg/>'
    },
  )
  assert.equal(fitted.omitted, 1)
  assert.equal(fitted.drawn.diagram.relationships.length, 0)
})

test('an entry’s data flow runs from its sources through entities into the columns they map to', () => {
  const flows = buildSequenceModel(entities, relationships, true)
  const database = buildDatabaseModel(entities, relationships)
  const movements = movementsOf(relationships)
  const labels = new Map(entities.map(each => [each.id, each.label]))
  const drawn = dataflowDiagram(
    flows,
    database,
    movements,
    id => labels.get(id) ?? id,
    id => entities.find(each => each.id === id)?.status ?? 'unchanged',
    'ctl.create',
    {comparing: true},
  )
  const {diagram, subjectOf} = drawn
  assert.deepEqual(
    diagram.stages.map(each => each.label),
    ['來源', '實體', '資料表'],
  )
  const name = id => labels.get(subjectOf.get(id))
  assert.deepEqual(
    diagram.flows.map(each => [name(each.from), name(each.to), each.label, each.change ?? null]),
    [
      ['CheckinDto', 'CheckinRecord', 'Name', 'modified'],
      ['CheckinRecord', 'Checkins', 'Add 等 2 個', null],
    ],
  )
  assert.deepEqual(entriesWriting(flows, database, movements, 'checkins.name'), ['ctl.create'])
  assert.deepEqual(entriesWriting(flows, database, movements, 'invites.id'), [])
  // A table is written by the entries that write any of its columns or persist an entity mapped to it.
  assert.deepEqual(entriesWritingTable(flows, database, movements, 'Checkins'), ['ctl.create'])
  assert.deepEqual(entriesWritingTable(flows, database, movements, 'Invites'), [])
})

test('an entry writes a table a statement it runs writes, by the table’s name, and not one it only reads', () => {
  const withSql = [
    ...entities,
    row('Repo', 'type', 'InviteRepository', {project: 'Web.csproj'}),
    row('repo.add', 'member', 'Add', {memberKind: 'method'}),
    row('repo.find', 'member', 'Find', {memberKind: 'method'}),
    row('repo.add:sql:1', 'sql', 'insert invites', {api: 'exposed', text: null, tables: ['invites']}),
    row('repo.find:sql:1', 'sql', 'select checkins', {api: 'exposed', text: null, tables: ['checkins']}),
  ]
  const linked = [
    ...relationships,
    link('c20', 'contains', 'Repo', 'repo.add'),
    link('c21', 'contains', 'Repo', 'repo.find'),
    link('k20', 'calls', 'ctl.create', 'repo.add', {order: 1}),
    link('k21', 'calls', 'ctl.create', 'repo.find', {order: 2}),
    link('r20', 'runs', 'repo.add', 'repo.add:sql:1'),
    link('r21', 'runs', 'repo.find', 'repo.find:sql:1'),
  ]
  const flows = buildSequenceModel(withSql, linked, false)
  const database = buildDatabaseModel(withSql, linked)
  const movements = movementsOf(linked, withSql)
  assert.deepEqual(entriesWritingTable(flows, database, movements, 'Invites'), ['ctl.create'])
  assert.deepEqual(movements.get('repo.find'), undefined, 'a select writes nothing')
})

test('a data flow that doesn’t fit tries shorter labels, then leaves out what Archify reports', () => {
  const diagram = {
    flows: [
      {id: 'f0', from: 'n0', to: 'n1', label: 'AccountId 等 4 個'},
      {id: 'f1', from: 'n0', to: 'n2', label: 'NotifyEmail'},
    ],
  }
  const seen = []
  const fitted = fitDataflow(diagram, each => {
    seen.push(each.flows.map(flow => flow.label).join(', '))
    if (each.flows.length === 2) {
      throw Object.assign(new Error('x'), {archifyDiagnostics: [{message: 'dataflow flows[0] id "f0" "n0" -> "n1" crosses node "n2"'}]})
    }
    return '<svg/>'
  })
  assert.deepEqual(seen, ['AccountId 等 4 個, NotifyEmail', '4 項, NotifyEmail', '4 項, 1 項', '1 項'])
  assert.equal(fitted.omitted, 1)
})

test('the overview sets apart a table many refer to and keeps tables a key joins together', () => {
  // Ten tables refer to Users; Orders and Lines join each other; Zebra joins nothing.
  const tables = ['Users', 'Alpha', 'Orders', 'Beta', 'Lines', 'Zebra', ...Array.from({length: 8}, (_, index) => `T${index}`)]
  const rows = tables.flatMap(name => [
    row(name, 'table', name, {context: 'Db'}),
    row(`${name}.id`, 'column', 'Id', {type: 'uuid', primaryKey: true}),
    row(`${name}.user`, 'column', 'UserId', {type: 'uuid'}),
  ])
  const contains = tables.flatMap(name => [
    link(`c${name}`, 'contains', name, `${name}.id`),
    link(`u${name}`, 'contains', name, `${name}.user`),
  ])
  const key = (from, to) => link(`f${from}${to}`, 'relation', from, to, {columns: ['UserId'], principalColumns: ['Id']})
  const keys = [...tables.filter(name => name !== 'Users' && name !== 'Zebra').map(name => key(name, 'Users')), key('Lines', 'Orders')]
  const {diagram} = erdDiagram(buildDatabaseModel(rows, [...contains, ...keys]), null)
  const card = label => diagram.entities.find(each => each.label === label)
  assert.equal(card('Users').row, 0, 'the table many refer to stands first')
  assert.match(card('Users').sublabel, /12/u)
  assert.equal(diagram.relationships.length, 1, 'only the key between Lines and Orders is a line')
  assert.equal(card('Lines').row, card('Orders').row)
  assert.equal(Math.abs(card('Lines').col - card('Orders').col), 1, 'tables a key joins stand side by side')
  assert.deepEqual(card('Alpha').attributes.find(each => each.name === 'UserId').key, 'fk', 'a key to the set-apart table is still marked')
  assert.equal(card('Zebra').row, Math.max(...diagram.entities.map(each => each.row)), 'a table joined to nothing comes last')
})
