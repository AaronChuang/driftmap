import {test} from 'node:test'
import assert from 'node:assert/strict'
import {byImpact, changesOf, impactsOf, pairEntries, riskRank} from '../node_modules/.cache/test/entry-changes.js'
import {signaturePieces} from '../node_modules/.cache/test/signature-pieces.js'

const entry = (id, label, status = 'unchanged', changed = false, owner = 'Admin') => ({
  id,
  label,
  kind: 'http',
  owner,
  ownerLabel: owner,
  detail: `GET api/${label.toLowerCase()}`,
  changed,
  status,
})

test('an entry whose signature changed is one entry modified, naming the one it replaces', () => {
  const paired = pairEntries([
    entry('old', 'Audit', 'removed', true),
    entry('new', 'Audit', 'added', true),
    entry('gone', 'List', 'removed', true),
  ])
  assert.deepEqual(
    paired.map(each => [each.id, each.status, each.replaces]),
    [
      ['new', 'modified', 'old'],
      ['gone', 'removed', undefined],
    ],
    'a removed entry with no added twin stays removed',
  )
})

// Admin.audit calls Service.load (its body changed) which calls Store.save (re-signed); Admin itself is unchanged.
const member = (id, status, signature, before) => ({
  id,
  label: id,
  status,
  data: {signature},
  ...(before ? {before: {data: {signature: before}}} : {}),
})
const code = {
  types: new Map([
    ['Admin', {id: 'Admin', status: 'unchanged', members: [member('audit', 'unchanged', 'audit()')]}],
    ['Service', {id: 'Service', status: 'unchanged', members: [member('load', 'modified', 'load()', 'load()')]}],
    ['Store', {id: 'Store', status: 'modified', members: [member('save', 'modified', 'save(a, b)', 'save(a)')]}],
  ]),
}
const flows = {
  owner: new Map([
    ['audit', 'Admin'],
    ['load', 'Service'],
    ['save', 'Store'],
  ]),
  byId: new Map([
    ['audit', {status: 'unchanged', data: {}}],
    ['load', {status: 'modified', data: {}}],
    ['save', {status: 'modified', data: {}}],
  ]),
  steps: new Map([
    ['audit', [{to: 'load'}]],
    ['load', [{to: 'save'}]],
  ]),
  dispatches: new Map(),
}

test('what changed about an entry: nothing directly here, and along its flow a body and a signature, in the order reached', () => {
  const changes = changesOf(code, flows, entry('audit', 'Audit', 'unchanged', true))
  assert.deepEqual(changes.direct, [])
  assert.deepEqual(
    changes.through.map(each => [each.member, each.what, each.before, each.after]),
    [
      ['load', 'body', undefined, undefined],
      ['save', 'signature', 'save(a)', 'save(a, b)'],
    ],
  )
  assert.equal(riskRank(entry('audit', 'Audit', 'unchanged', true), changes), 4, 'only passing through changes')
})

test('a changed owner type counts as a direct change, and a review orders the riskiest first', () => {
  const onStore = {...entry('save', 'Save', 'unchanged', true, 'Store')}
  const changes = changesOf(code, flows, onStore)
  assert.deepEqual(
    changes.direct.map(each => each.what),
    ['signature', 'type'],
  )
  const entries = [entry('audit', 'Audit', 'unchanged', true), onStore, {...entry('new', 'Audit', 'modified', true), replaces: 'old'}]
  const impacts = impactsOf(code, flows, entries)
  assert.deepEqual(
    entries.toSorted(byImpact(impacts)).map(each => each.id),
    ['new', 'save', 'audit'],
    're-signed, then changed directly, then passing through',
  )
})

test('a signature diff marks the words it lost and gained, the rest kept', () => {
  const pieces = signaturePieces('Query(int page)', 'Query(int page, int size)')
  assert.equal(
    pieces
      .filter(piece => piece.change === 'added')
      .map(piece => piece.text)
      .join(''),
    ', int size',
  )
  assert.equal(pieces.filter(piece => piece.change === 'removed').length, 0)
})
