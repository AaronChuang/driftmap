import assert from 'node:assert/strict'
import {test} from 'node:test'
import {modelOf} from './codemodel-fixture.ts'

const angularConfig = JSON.stringify({
  compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', experimentalDecorators: true},
  include: ['src/**/*'],
})

// The framework's own declarations, outside the program's sources, as an installed package's would be.
const angular = {
  'src/angular.ts': `export function Component(options: object): ClassDecorator { return () => {} }
export function Directive(options: object): ClassDecorator { return () => {} }
export function Injectable(options?: object): ClassDecorator { return () => {} }
export function Output(alias?: string): PropertyDecorator { return () => {} }
`,
  'src/core.d.ts': `declare class EventEmitter<T> { emit(value?: T): void }
declare function output<T>(options?: {alias?: string}): {emit(value: T): void}
`,
}

test('an Angular output raised calls the handlers its parent binds to it, by selector and alias', async t => {
  const {edge, entity} = await modelOf(
    t,
    {
      'tsconfig.json': angularConfig,
      ...angular,
      'src/api.ts': `export async function save(id: string): Promise<void> { await fetch(\`/api/orders/\${id}\`, {method: 'PUT'}) }\n`,
      'src/order-row.component.ts': `import {Component, Output} from './angular'
@Component({selector: 'app-order-row', template: '<button (click)="pick()">Pick</button><button (click)="drop()">Drop</button>'})
export class OrderRowComponent {
  @Output() picked = new EventEmitter<string>()
  dropped = output<string>({alias: 'removed'})
  pick() { this.picked.emit('1') }
  drop() { this.dropped.emit('1') }
}
`,
      'src/tip.directive.ts': `import {Directive, Output} from './angular'
@Directive({selector: 'button[appTip]'})
export class TipDirective {
  @Output('tipShown') shown = new EventEmitter<void>()
  show() { this.shown.emit() }
}
`,
      'src/orders.component.ts': `import {Component} from './angular'
import {save} from './api'
@Component({
  selector: 'app-orders',
  template: '<app-order-row (picked)="onPicked($event)" (removed)="onRemoved()"></app-order-row><button appTip (tipShown)="onTip()">?</button>',
})
export class OrdersComponent {
  async onPicked(id: string) { await save(id) }
  onRemoved() {}
  onTip() {}
}
`,
    },
    'tsconfig.json',
  )
  const row = 'ts:M:src/order-row.component.ts#OrderRowComponent'
  const orders = 'ts:M:src/orders.component.ts#OrdersComponent'
  assert.equal(edge('calls', `${row}.pick`, `${orders}.onPicked`)?.data?.order, 0, 'emitting an output calls the parent handler')
  assert.ok(edge('calls', `${row}.drop`, `${orders}.onRemoved`), 'output() is bound by its alias')
  assert.ok(edge('calls', 'ts:M:src/tip.directive.ts#TipDirective.show', `${orders}.onTip`), 'a directive is bound by its attribute')
  assert.ok(edge('calls', `${orders}.onPicked`, 'ts:M:src/api.ts#save'))
  assert.equal(edge('calls', `${row}.pick`, `${orders}.onRemoved`), undefined, 'another output calls nothing here')
  const triggers = entity(`${orders}.onPicked`)?.data?.triggers
  assert.ok(Array.isArray(triggers) && triggers.some(each => typeof each === 'string' && each.startsWith('(picked) <app-order-row>')))
})

test('a Vue emit calls the handlers its parent binds to the event, written in either case', async t => {
  const {edge} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler'},
        include: ['src/**/*'],
      }),
      'src/Row.vue': `<template><button @click="close">x</button></template>
<script setup lang="ts">
declare function defineEmits<T>(): T
const emit = defineEmits<{(event: 'close'): void; (event: 'toggleSubBlock', id: string): void}>()
function close() {
  emit('toggleSubBlock', '1')
  emit('close')
}
</script>
`,
      'src/List.vue': `<template><Row @close="onClose" @toggle-sub-block="(id) => toggle(id)" /></template>
<script setup lang="ts">
import Row from './Row.vue'
function onClose() {}
function toggle(id: string) {}
</script>
`,
    },
    'tsconfig.json',
  )
  const close = 'ts:M:src/Row.vue#close'
  assert.equal(edge('calls', close, 'ts:M:src/List.vue#toggle')?.data?.order, 0, 'a kebab-case binding hears a camelCase emit')
  assert.equal(edge('calls', close, 'ts:M:src/List.vue#onClose')?.data?.order, 1)
  assert.equal(edge('calls', close, 'ts:P:src/Row.vue#emit'), undefined, 'emitting is no call of the emit function')
})

test('Angular guards and resolvers are entries started by their route', async t => {
  const {entity} = await modelOf(
    t,
    {
      'tsconfig.json': angularConfig,
      ...angular,
      'src/admin.component.ts': `import {Component} from './angular'\n@Component({template: ''})\nexport class AdminComponent {}\n`,
      'src/guards.ts': `import {Injectable} from './angular'
@Injectable()
export class AuthGuard { canActivate(): boolean { return true } }
export const adminGuard = () => true
export function roleGuard(role: string) { return () => role === 'admin' }
@Injectable()
export class UserResolver { resolve(): string { return 'me' } }
`,
      'src/app.routes.ts': `import {AdminComponent} from './admin.component'
import {AuthGuard, adminGuard, roleGuard, UserResolver} from './guards'
export const routes = [
  {
    path: 'admin',
    component: AdminComponent,
    canActivate: [AuthGuard, roleGuard('admin')],
    canMatch: [adminGuard, () => false],
    resolve: {user: UserResolver},
  },
]
`,
    },
    'tsconfig.json',
  )
  const guards = 'ts:M:src/guards.ts'
  assert.deepEqual(entity(`${guards}#AuthGuard.canActivate`)?.data?.triggers, ['canActivate /admin'])
  assert.equal(entity(`${guards}#AuthGuard.canActivate`)?.data?.entry, 'ui')
  assert.deepEqual(entity(`${guards}#adminGuard`)?.data?.triggers, ['canMatch /admin'])
  assert.deepEqual(entity(`${guards}#roleGuard`)?.data?.triggers, ['canActivate /admin'], 'a factory is its guard')
  assert.deepEqual(entity(`${guards}#UserResolver.resolve`)?.data?.triggers, ['resolve /admin'])
})

test('a member counts the ways through its code, its inner functions apart', async t => {
  const {entity} = await modelOf(
    t,
    {
      'tsconfig.json': angularConfig,
      'src/rules.ts': `export class Rules {
  check(a: number, b?: string): string {
    if (a > 1 && b) return b
    for (const x of [a]) { try { void x } catch { return '' } }
    switch (a) { case 1: return 'one'; default: return b ?? 'none' }
  }
  plain(): number { return 1 }
}
export const pick = (on: boolean) => (on ? 'yes' : 'no')
export function outer(xs: number[]) {
  function inner() { if (xs.length) return 1 }
  return xs.filter(x => x > 0 || x < -1).length + (inner() ?? 0)
}
`,
    },
    'tsconfig.json',
  )
  const branches = (id: string) => entity(id)?.data?.branches
  // One, and: if, &&, for, catch, case 1, ??.
  assert.equal(branches('ts:M:src/rules.ts#Rules.check'), 7)
  assert.equal(branches('ts:M:src/rules.ts#Rules.plain'), 1)
  assert.equal(branches('ts:M:src/rules.ts#pick'), 2, 'an arrow function deciding in its expression')
  // One, and: || in the callback, ?? ; not the inner function's if.
  assert.equal(branches('ts:M:src/rules.ts#outer'), 3)
})
