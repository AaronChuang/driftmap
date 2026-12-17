import assert from 'node:assert/strict'
import {test} from 'node:test'
import {controlLabel, triggerOf} from '../src/codemodel/labels.ts'
import {guardTriggers, joinPath, pathsOf, type Route} from '../src/codemodel/route-paths.ts'
import {eventBindings} from '../src/codemodel/templates.ts'
import {pugHtml} from '../src/codemodel/pug.ts'
import {vueBindings, vueTags, vueTemplate} from '../src/codemodel/vue.ts'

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
  const bound = `<button :aria-label="t('chat.send')" @click="send"><svg></svg></button><a [attr.title]="'Help' | translate" (click)="help()"></a>`
  assert.deepEqual(
    [...vueBindings(bound), ...eventBindings(bound)].map(binding => controlLabel(binding.following, binding.element, binding.attributes)),
    ['chat.send', 'Help'],
  )
})

test('a Pug template renders its tags, attributes, words and children as the HTML its bindings are read from', () => {
  const component = `<template lang="pug">
.composer
  //- left out, with what it holds
    button(@click="never") Never
  textarea.input(
    v-model="text"
    :placeholder="t('chat.placeholder')",
    @keydown="onKeydown"
  )
  button.send(type="button" :aria-label="t('chat.send')" @click="send")
    ArrowUp(:size="14")
  template(v-if="open")
    ul
      li: a(@click="pick") Pick #[strong {{ t('chat.one') }}]
  p.
    Words (not tags)
  img(src="x.png")
  | Done
</template>`
  const html = vueTemplate(component)
  assert.deepEqual(
    vueBindings(html).map(binding => [
      binding.event,
      binding.element,
      controlLabel(binding.following, binding.element, binding.attributes),
    ]),
    [
      ['keydown', 'textarea', 'chat.placeholder'],
      ['click', 'button', 'chat.send'],
      ['click', 'a', 'Pick chat.one'],
    ],
  )
  assert.deepEqual(vueTags(html), ['div', 'textarea', 'button', 'ArrowUp', 'template', 'ul', 'li', 'a', 'strong', 'p', 'img'])
  assert.match(html, /<p>\nWords \(not tags\)\n<\/p>/u)
  assert.equal(pugHtml('#main.a.b(data-x="1") hi'), '<div class="a b" id="main" data-x="1">hi\n</div>')
  assert.equal(pugHtml('p= message\nspan #{count} left'), '<p>{{ message }}\n</p>\n<span>{{ count }} left\n</span>')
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
        {path: '', components: ['Home'], children: [], guards: []},
        {path: 'admin', components: ['Shell'], children: ['admin'], guards: [{key: 'canActivate', member: 'auth'}]},
      ],
    ],
    [
      'admin',
      [
        {path: '', components: ['Dashboard'], children: [], guards: []},
        {path: 'orders', components: ['Orders'], children: [], guards: []},
      ],
    ],
    ['loop', [{path: 'again', components: ['Again'], children: ['loop'], guards: []}]],
  ])
  assert.deepEqual(Object.fromEntries(pathsOf(tables)), {
    Home: ['/'],
    Shell: ['/admin'],
    Dashboard: ['/admin'],
    Orders: ['/admin/orders'],
    Again: ['/again'],
  })
  assert.deepEqual(Object.fromEntries(guardTriggers(tables)), {auth: ['canActivate /admin']})
})
