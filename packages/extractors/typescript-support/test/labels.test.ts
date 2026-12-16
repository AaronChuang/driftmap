import assert from 'node:assert/strict'
import {test} from 'node:test'
import {controlLabel, triggerOf} from '../src/codemodel/labels.ts'
import {joinPath, pathsOf, type Route} from '../src/codemodel/route-paths.ts'
import {eventBindings} from '../src/codemodel/templates.ts'
import {vueBindings} from '../src/codemodel/vue.ts'

test("a control's label is its own words, quoted interpolations kept and computed ones left out, else a naming attribute", () => {
  const angular = `<button (click)="save()"><i class="icon"></i> {{ 'Save' | translate }} {{ count }}</button>
    <button (click)="close()" aria-label="Close dialog"><svg></svg></button>
    <a (click)="open()">  View   every
      order of this customer since the account was opened  </a>`
  assert.deepEqual(
    eventBindings(angular).map(binding =>
      triggerOf(`(${binding.event})`, binding.element, controlLabel(binding.following, binding.element, binding.attributes)),
    ),
    ['(click) <button> Save', '(click) <button> Close dialog', '(click) <a> View every order of this customer since…'],
  )
  const vue = `<button @click="remove">刪除</button><input @keyup.enter="search" placeholder="搜尋訂單"><li @click="pick">{{ item }}</li>`
  assert.deepEqual(
    vueBindings(vue).map(binding => controlLabel(binding.following, binding.element, binding.attributes)),
    ['刪除', '搜尋訂單', undefined],
  )
  assert.equal(controlLabel('never closed', 'b', ''), undefined)
})

test('route paths join under their parents, absolute children stay, and an unnamed table is mounted at the root', () => {
  assert.equal(joinPath('', ''), '/')
  assert.equal(joinPath('/admin', 'orders/:id'), '/admin/orders/:id')
  assert.equal(joinPath('/admin', '/login'), '/login')
  assert.equal(joinPath('/admin/', ''), '/admin')
  const tables = new Map<string, Route<string>[]>([
    [
      'root',
      [
        {path: '', components: ['Home'], children: []},
        {path: 'admin', components: ['Shell'], children: ['admin']},
      ],
    ],
    [
      'admin',
      [
        {path: '', components: ['Dashboard'], children: []},
        {path: 'orders', components: ['Orders'], children: []},
      ],
    ],
    ['loop', [{path: 'again', components: ['Again'], children: ['loop']}]],
  ])
  assert.deepEqual(Object.fromEntries(pathsOf(tables)), {
    Home: ['/'],
    Shell: ['/admin'],
    Dashboard: ['/admin'],
    Orders: ['/admin/orders'],
    Again: ['/again'],
  })
})
