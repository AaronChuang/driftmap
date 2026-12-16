import {test} from 'node:test'
import assert from 'node:assert/strict'
import {screensOf} from '../node_modules/.cache/test/screens.js'

const entry = (id, owner, detail) => ({id, label: id, kind: 'ui', owner, ownerLabel: owner, detail, changed: true, status: 'unchanged'})
const type = routes => ({data: routes ? {routes} : {}})

test('affected controls are listed by the pages their component is on, an unrouted child under the page that renders it', () => {
  const code = {
    types: new Map([
      ['Orders', type(['/admin/orders'])],
      ['Row', type()],
      ['Cell', type()],
      ['Home', type(['/', '/home'])],
      ['Dialog', type()],
    ]),
  }
  const flows = {
    owner: new Map([
      ['Orders.setup', 'Orders'],
      ['Row.setup', 'Row'],
      ['Cell.setup', 'Cell'],
      ['Home.setup', 'Home'],
    ]),
    steps: new Map([
      ['Orders.setup', [{to: 'Row.setup', kind: 'calls'}]],
      ['Row.setup', [{to: 'Cell.setup', kind: 'calls'}]],
    ]),
  }
  const affected = [
    {entry: entry('Cell.remove', 'Cell', '(@click) <button> 刪除'), status: 'unchanged'},
    {entry: entry('Home.search', 'Home', '(@keyup) <input> 搜尋'), status: 'added'},
    {entry: entry('Dialog.close', 'Dialog', '(@click) <button> 關閉'), status: 'unchanged'},
  ]
  assert.deepEqual(
    screensOf(affected, code, flows).map(screen => [
      screen.path,
      screen.components.map(each => [each.owner, each.entries.map(one => one.entry.id)]),
    ]),
    [
      ['/', [['Home', ['Home.search']]]],
      ['/admin/orders', [['Cell', ['Cell.remove']]]],
      ['/home', [['Home', ['Home.search']]]],
      [undefined, [['Dialog', ['Dialog.close']]]],
    ],
  )
})
