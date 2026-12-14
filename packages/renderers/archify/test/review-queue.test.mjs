import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reachOf, reviewQueue} from '../node_modules/.cache/test/review-queue.js'
import {isUiComponent} from '../node_modules/.cache/test/ui-component.js'

// Two entries: a page's click requests the API's List, and the API's Audit calls a store.
const flows = {
  owner: new Map([
    ['click', 'Page'],
    ['list', 'Api'],
    ['audit', 'Api'],
    ['save', 'Store'],
  ]),
  steps: new Map([
    ['click', [{to: 'list'}]],
    ['audit', [{to: 'save'}]],
  ]),
  dispatches: new Map(),
}
const places = new Map([
  ['Page', {project: 'web', namespace: 'Pages'}],
  ['Api', {project: 'api', namespace: 'Controllers'}],
  ['Store', {project: 'api', namespace: 'Data'}],
])
const entry = (id, kind, status, replaces) => ({
  id,
  label: id,
  kind,
  owner: flows.owner.get(id),
  ownerLabel: '',
  changed: true,
  status,
  replaces,
})
const entries = [entry('click', 'ui', 'unchanged'), entry('list', 'http', 'modified', 'oldList'), entry('audit', 'http', 'removed')]

test('reach counts the entries whose flow passes each member and namespace', () => {
  const reach = reachOf(flows, places, entries)
  assert.equal(reach.members.get('list'), 2, 'the page requests it, and it is an entry itself')
  assert.equal(reach.members.get('save'), 1)
  assert.equal(reach.namespaces.get('api\nControllers'), 3)
  assert.equal(reach.namespaces.get('web\nPages'), 1)
})

test('a page component is not an API', () => {
  assert.equal(isUiComponent({data: {decorator: 'Component'}}), true)
  assert.equal(isUiComponent({data: {decorator: 'Injectable'}}), false)
  assert.equal(isUiComponent(undefined), false)
})

test('the review queue: routes, then the public API, tables, cycles and dependencies, each by its reach', () => {
  const analysis = {
    change: {
      api: [
        {member: 'list', owner: 'Api', status: 'modified'},
        {member: 'save', owner: 'Store', status: 'modified'},
        {member: 'title', owner: 'Page', status: 'added', ui: true},
      ],
      schema: [{table: 'orders', status: 'modified'}],
    },
    cycleChanges: [{level: 'namespace', status: 'added', cycle: {path: ['a', 'b'], members: ['a', 'b']}}],
    newDependencies: [{from: 'a', to: 'b'}],
  }
  const {items, all, total, rest} = reviewQueue({analysis, entries, reach: reachOf(flows, places, entries)}, 4)
  assert.deepEqual(
    items.map(each => [each.kind, each.subject, each.status]),
    [
      ['route', 'list', 'modified'],
      ['route', 'audit', 'removed'],
      ['api', 'save', 'modified'],
      ['table', 'orders', 'modified'],
    ],
    "the route a page calls first; the API change on a route isn't told twice; a page's field isn't the API",
  )
  assert.equal(total, 6, 'the cycle and the dependency wait past the limit')
  assert.equal(rest?.kind, 'cycle', 'what is left out begins at the cycle, where 還有 N 項 opens')
  assert.equal(all.length, total, 'n and p step through every item, past the ones the summary shows first')
})

test('the place in the queue follows the view, back and forward too, and a step goes on from it', async () => {
  const {placeIn, stepTo} = await import('../node_modules/.cache/test/review-place.js')
  const all = [
    {kind: 'route', subject: 'audit', status: 'modified'},
    {kind: 'api', subject: 'save', owner: 'Store', status: 'modified'},
    {kind: 'table', subject: 'orders', status: 'modified'},
  ]
  const queue = {items: all, all, total: 3}
  const base = {tab: 'summary', entryChosen: null, tableChosen: undefined, picked: null, pickedMember: null, finding: null}
  const reviewed = ['route-audit', 'api-save', 'table-orders']
  // Back from the table to the member: the place is the member's, whatever was opened last.
  const atMember = {...base, tab: 'class', picked: 'Store', pickedMember: 'save', reviewed}
  assert.deepEqual(placeIn(queue, atMember), {at: 1, shown: true})
  assert.equal(stepTo(queue, atMember, 1)?.subject, 'orders')
  // A view the queue doesn't hold: the last opened is the place, p comes back to it and n goes past it.
  const elsewhere = {...base, tab: 'erd', tableChosen: 'users', reviewed: ['route-audit']}
  assert.deepEqual(placeIn(queue, elsewhere), {at: 0, shown: false})
  assert.equal(stepTo(queue, elsewhere, -1)?.subject, 'audit')
  assert.equal(stepTo(queue, elsewhere, 1)?.subject, 'save')
})
