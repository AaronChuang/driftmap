import {test} from 'node:test'
import assert from 'node:assert/strict'
import {found, jumpItems, recentOf} from '../node_modules/.cache/test/jump.js'

const web = 'src/Web/Web.csproj'
const type = (id, label, changed = false) => [id, {id, label, changed}]
const sources = {
  code: {
    types: new Map([
      type('Account', 'Account'),
      type('IamAccountService', 'IamAccountService', true),
      type('AccountDto', 'AccountDto'),
      type('ActiveAccount', 'ActiveAccount'),
    ]),
  },
  flows: {entries: [{id: 'add', label: 'AccountsController.Add', owner: 'Ctl', detail: 'POST api/accounts', changed: false}]},
  database: {tables: new Map([['t', {id: 't', label: 'IamAccounts', context: 'IamDbContext', changed: true}]])},
  structure: {
    types: new Map([
      ['Account', {project: web, namespace: 'Web.Data', changed: false}],
      ['IamAccountService', {project: web, namespace: 'Web.Services', changed: true}],
    ]),
  },
}
const items = jumpItems(sources)

test('a name is found whole first, then at its start, then at a word inside it, shorter names first', () => {
  assert.deepEqual(
    found(items, 'account', false)
      .map(each => each.label)
      .slice(0, 6),
    ['Account', 'AccountDto', 'AccountsController.Add', 'IamAccounts', 'ActiveAccount', 'IamAccountService'],
  )
})

test('every word of a query must be found, in the name or where it is', () => {
  assert.deepEqual(
    found(items, 'account services', false).map(each => each.label),
    ['IamAccountService'],
  )
  assert.deepEqual(
    found(items, 'post accounts', false).map(each => each.kind),
    ['entry'],
  )
})

test("namespaces and projects are found too, and a comparison's changed items stand first and alone without a query", () => {
  assert.ok(found(items, 'services', false).some(each => each.kind === 'namespace' && each.scope.namespace === 'Web.Services'))
  assert.ok(found(items, 'web', false).some(each => each.kind === 'project'))
  assert.deepEqual(
    found(items, '', true).map(each => each.label),
    ['IamAccountService', 'IamAccounts', 'Web', 'Web.Services'],
  )
  assert.deepEqual(found(items, '', false), [])
})

test('with nothing typed, the box offers the places just visited, the latest first, then in a comparison what changed', () => {
  const visited = [
    {kind: 'type', id: 'A', label: 'A', detail: '', changed: false},
    {kind: 'type', id: 'B', label: 'B', detail: '', changed: true},
    {kind: 'table', id: 'T', label: 'T', detail: '', changed: false},
  ]
  const recent = recentOf([
    {chosen: 'A', entryChosen: null, tableChosen: undefined, picked: null},
    {chosen: null, entryChosen: null, tableChosen: 'T', picked: 'T'},
  ])
  assert.deepEqual(recent, ['T', 'A'])
  assert.deepEqual(
    found(visited, '', true, recent).map(item => item.id),
    ['T', 'A', 'B'],
  )
  assert.deepEqual(
    found(visited, '', false, []).map(item => item.id),
    [],
  )
})
