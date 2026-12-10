import {test} from 'node:test'
import assert from 'node:assert/strict'
import {neighbourhood, routeBetween, routeStyle} from '../node_modules/.cache/test/path.js'

// A controller calls a service, which calls a store and a client; the store writes a table; a job also uses the client.
const lines = [
  {from: 'controller', to: 'service'},
  {from: 'service', to: 'store'},
  {from: 'service', to: 'client'},
  {from: 'store', to: 'table'},
  {from: 'job', to: 'client'},
  {from: 'controller', to: 'store'},
]

test('a route follows the lines as drawn, the shortest way', () => {
  assert.deepEqual(routeBetween('controller', 'table', lines), {cards: ['controller', 'store', 'table'], direction: 'forward'})
})

test('a route against the lines is read from its end back, and two users of one card meet through it', () => {
  assert.deepEqual(routeBetween('table', 'service', lines), {cards: ['table', 'store', 'service'], direction: 'backward'})
  assert.deepEqual(routeBetween('job', 'service', lines), {cards: ['job', 'client', 'service'], direction: 'either'})
  assert.equal(routeBetween('job', 'island', lines), undefined)
})

test("a card's neighbourhood is the cards a line joins it to", () => {
  assert.deepEqual([...neighbourhood('service', lines)].toSorted(), ['client', 'controller', 'service', 'store'])
})

test('a route keeps its cards and the lines between them, either way, and dims the rest', () => {
  const style = routeStyle(['controller', 'store', 'table'])
  assert.match(style, /:not\(\[data-node-id="controller"\]\):not\(\[data-node-id="store"\]\):not\(\[data-node-id="table"\]\)/u)
  assert.match(style, /\[data-edge-from="store"\]\[data-edge-to="controller"\]/u)
  assert.match(style, /stroke: var\(--accent\)/u)
  assert.doesNotMatch(routeStyle(['alone']), /stroke/u)
})
