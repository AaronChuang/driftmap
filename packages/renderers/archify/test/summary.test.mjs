import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildModel} from '../node_modules/.cache/test/model.js'
import {buildArchitectureModel} from '../node_modules/.cache/test/architecture.js'
import {buildSequenceModel} from '../node_modules/.cache/test/sequence.js'
import {buildDatabaseModel} from '../node_modules/.cache/test/database.js'
import {anyChange, summarize} from '../node_modules/.cache/test/summary.js'

const row = (id, kind, label, data = {}, status = 'unchanged', ends = {}) => ({id, kind, label, data, status, ...ends})
const link = (id, kind, from, to, data = {}, status = 'unchanged') => row(id, kind, '', data, status, {from, to})

// Two projects: the web one's checkout action reaches a service whose method is new; the admin project lost a type.
// The checkout table's name column changed; the health action reaches nothing that changed.
const entities = [
  row('Ctl', 'type', 'CheckoutController', {project: 'Web.csproj', namespace: 'Shop.Web'}),
  row('ctl.create', 'member', 'Create', {memberKind: 'method', entry: 'http', route: 'api/checkout', httpMethod: 'POST'}),
  row('Health', 'type', 'HealthController', {project: 'Web.csproj', namespace: 'Shop.Web'}),
  row('health.get', 'member', 'Get', {memberKind: 'method', entry: 'http', route: 'health', httpMethod: 'GET'}),
  row('Svc', 'type', 'CheckoutService', {project: 'Web.csproj', namespace: 'Shop.Core'}),
  row('svc.save', 'member', 'Save', {memberKind: 'method'}, 'added'),
  row('Old', 'type', 'LegacyReport', {project: 'Admin.csproj', namespace: 'Shop.Admin'}, 'removed'),
  row('Checkouts', 'table', 'Checkouts', {context: 'ShopDbContext'}),
  row('checkouts.id', 'column', 'Id', {type: 'bigint', primaryKey: true}),
  row('checkouts.name', 'column', 'Name', {type: 'nvarchar(64)'}, 'modified'),
]
const relationships = [
  link('c1', 'contains', 'Ctl', 'ctl.create'),
  link('c2', 'contains', 'Health', 'health.get'),
  link('c3', 'contains', 'Svc', 'svc.save'),
  link('c4', 'contains', 'Checkouts', 'checkouts.id'),
  link('c5', 'contains', 'Checkouts', 'checkouts.name'),
  link('k1', 'calls', 'ctl.create', 'svc.save', {order: 0}, 'added'),
]

const summaryOf = (rows, links) =>
  summarize(
    buildModel(rows, links),
    buildArchitectureModel(rows, links),
    buildDatabaseModel(rows, links),
    buildSequenceModel(rows, links, true),
  )

test('a comparison is summarised layer by layer, with the entries whose flow reaches a change', () => {
  const summary = summaryOf(entities, relationships)
  assert.deepEqual(summary.projects, {changed: 2, total: 2})
  assert.deepEqual(summary.namespaces, {changed: 2, total: 3})
  // The service holds a new member, so it counts as modified; the legacy report is removed.
  assert.deepEqual(summary.types, {added: 0, modified: 1, removed: 1, total: 4})
  assert.deepEqual(summary.members, {added: 1, modified: 0, removed: 0, total: 3})
  assert.deepEqual(summary.tables, {added: 0, modified: 1, removed: 0, total: 1})
  assert.deepEqual(summary.columns, {added: 0, modified: 1, removed: 0, total: 2})
  assert.deepEqual(
    summary.entries.http.map(({entry, status}) => [entry.label, status]),
    [['Create', 'unchanged']],
  )
  assert.equal(summary.totalEntries, 2)
  assert.equal(anyChange(summary), true)
})

test('a model without tables has no table counts, and one without changes has nothing to summarise', () => {
  const rows = entities.filter(each => !['table', 'column'].includes(each.kind)).map(each => ({...each, status: 'unchanged'}))
  const links = relationships.filter(each => !each.from.startsWith('Checkouts')).map(each => ({...each, status: 'unchanged'}))
  const summary = summaryOf(rows, links)
  assert.equal(summary.tables, undefined)
  assert.equal(summary.columns, undefined)
  assert.equal(anyChange(summary), false)
})
