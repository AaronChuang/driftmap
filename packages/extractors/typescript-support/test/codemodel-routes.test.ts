import assert from 'node:assert/strict'
import {test} from 'node:test'
import {modelOf} from './codemodel-fixture.ts'

const angularConfig = JSON.stringify({
  compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', experimentalDecorators: true},
  include: ['src/**/*'],
})

const angular = `export function Component(options: object): ClassDecorator { return () => {} }
export function NgModule(options: object): ClassDecorator { return () => {} }
export function Injectable(options?: object): ClassDecorator { return () => {} }
export function inject<T>(token: new () => T): T { return new token() }
export const RouterModule = {forChild: (routes: unknown[]) => routes, forRoot: (routes: unknown[]) => routes}
`

test("React Router's <Route> elements give their components paths, nested and as an index", async t => {
  const {entity} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({compilerOptions: {strict: true, target: 'es2022', jsx: 'preserve'}, include: ['src']}),
      'src/jsx.d.ts': 'declare namespace JSX { interface IntrinsicElements { [name: string]: unknown } }\n',
      'src/router.tsx': `export function Routes(props: {children?: unknown}) { return null }
export function Route(props: {path?: string; index?: boolean; element?: unknown; children?: unknown}) { return null }
`,
      'src/pages.tsx': `export function Shell() { return <main /> }
export function Dashboard() { return <div /> }
export function Orders() { return <ul /> }
export function Login() { return <form /> }
`,
      'src/app.tsx': `import {Routes, Route} from './router'
import {Shell, Dashboard, Orders, Login} from './pages'
export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="admin" element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="orders" element={<Orders />} />
      </Route>
    </Routes>
  )
}
`,
    },
    'tsconfig.json',
  )
  // Each page is a function of one module, so the module is shown at every path its pages are.
  assert.deepEqual(entity('ts:T:src/pages.tsx')?.data?.routes, ['/admin', '/admin/orders', '/login'])
})

test('an Angular module registering routes with forChild gives a lazy route its children; an inline guard is an entry', async t => {
  const {entity, edge} = await modelOf(
    t,
    {
      'tsconfig.json': angularConfig,
      'src/angular.ts': angular,
      'src/auth.ts': `import {Injectable} from './angular'
@Injectable()
export class Auth { signedIn(): boolean { return true } }
`,
      'src/orders.component.ts': `import {Component} from './angular'\n@Component({template: ''})\nexport class OrdersComponent {}\n`,
      'src/admin.module.ts': `import {NgModule, RouterModule} from './angular'
import {OrdersComponent} from './orders.component'
const ADMIN = [{path: 'orders', component: OrdersComponent}]
@NgModule({imports: [RouterModule.forChild(ADMIN)]})
export class AdminModule {}
`,
      'src/app.routes.ts': `import {inject} from './angular'
import {Auth} from './auth'
export const routes = [
  {
    path: 'admin',
    loadChildren: () => import('./admin.module').then(m => m.AdminModule),
    canActivate: [() => inject(Auth).signedIn()],
  },
]
`,
    },
    'tsconfig.json',
  )
  assert.deepEqual(entity('ts:T:src/orders.component.ts#OrdersComponent')?.data?.routes, ['/admin/orders'])
  const guard = 'ts:M:src/app.routes.ts#canActivate@7'
  assert.deepEqual(entity(guard)?.data?.triggers, ['canActivate /admin'])
  assert.ok(edge('calls', guard, 'ts:M:src/auth.ts#Auth.signedIn'), 'an inline guard calls what it calls')
})

test('an Angular model raises its change when set, and an effect is an entry', async t => {
  const {entity, edge} = await modelOf(
    t,
    {
      'tsconfig.json': angularConfig,
      'src/angular.ts': angular,
      'src/core.d.ts': `declare function model<T>(options?: {alias?: string}): {set(value: T): void; update(change: (value: T) => T): void}
declare function signal<T>(value: T): {set(value: T): void; (): T}
declare function effect(run: () => void): void
`,
      'src/api.ts': `export function track(n: number): void {}\n`,
      'src/counter.component.ts': `import {Component} from './angular'
import {track} from './api'
@Component({selector: 'app-counter', template: '<button (click)="up()">+</button>'})
export class CounterComponent {
  count = model<number>()
  seen = signal(0)
  constructor() {
    effect(() => track(this.seen()))
  }
  up() { this.count.update(n => n + 1) }
}
`,
      'src/page.component.ts': `import {Component} from './angular'
@Component({template: '<app-counter (countChange)="saved($event)" />'})
export class PageComponent {
  saved(n: number) {}
}
`,
    },
    'tsconfig.json',
  )
  const counter = 'ts:M:src/counter.component.ts#CounterComponent'
  assert.ok(edge('calls', `${counter}.up`, 'ts:M:src/page.component.ts#PageComponent.saved'), 'setting a model raises nameChange')
  const triggers = entity(`${counter}.constructor`)?.data?.triggers
  assert.ok(Array.isArray(triggers) && triggers.includes('effect'), 'an effect starts its constructor')
})

test("a Vue child's template $emit starts its parent's handler from the child's control", async t => {
  const {entity} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler'},
        include: ['src/**/*'],
      }),
      'src/Row.vue': `<template><button @click="$emit('remove')">Remove</button></template>
<script setup lang="ts">
</script>
`,
      'src/List.vue': `<template><Row @remove="onRemove" /></template>
<script setup lang="ts">
import Row from './Row.vue'
function onRemove() {}
</script>
`,
    },
    'tsconfig.json',
  )
  const triggers = entity('ts:M:src/List.vue#onRemove')?.data?.triggers
  assert.ok(Array.isArray(triggers) && triggers.includes('(@click) <button> Remove'), JSON.stringify(triggers))
})
