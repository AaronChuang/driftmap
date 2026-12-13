import {test} from 'node:test'
import assert from 'node:assert/strict'
import {relationsOf} from '../node_modules/.cache/test/relations.js'

const type = label => ({id: label, label, status: 'unchanged', data: {}, members: [], changed: false})
const code = {
  types: new Map(['Ctl', 'Svc', 'Repo', 'Base', 'Log'].map(id => [id, type(id)])),
  edges: [
    {from: 'Ctl', to: 'Svc', kind: 'dependency', status: 'unchanged'},
    {from: 'Svc', to: 'Repo', kind: 'association', status: 'unchanged'},
    {from: 'Svc', to: 'Base', kind: 'inheritance', status: 'unchanged'},
    {from: 'Svc', to: 'Log', kind: 'dependency', status: 'added'},
  ],
}

test("a type's relations are the types that use it and the types it uses, changed and strongest first", () => {
  const {users, used} = relationsOf(code, 'Svc')
  assert.deepEqual(
    users.map(each => each.type),
    ['Ctl'],
  )
  assert.deepEqual(
    used.map(each => [each.type, each.kind]),
    [
      ['Log', 'dependency'],
      ['Base', 'inheritance'],
      ['Repo', 'association'],
    ],
  )
})

test('a type nothing relates to has no relations', () => {
  assert.deepEqual(relationsOf(code, 'Log').used, [])
  assert.deepEqual(
    relationsOf(code, 'Log').users.map(each => each.type),
    ['Svc'],
  )
})
