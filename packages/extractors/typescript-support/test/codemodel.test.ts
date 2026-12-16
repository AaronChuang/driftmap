import assert from 'node:assert/strict'
import {mkdir, rm, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {collectTypeScript, type HelperContext} from './support.ts'
import {eventBindings, handlerCalls} from '../src/codemodel/templates.ts'
import {vueBindings, vueExpressions, vueHandlerCalls, vueNames, vueScript, vueTags} from '../src/codemodel/vue.ts'
import type {Entity, Relationship} from '../src/types.js'

test('template event bindings name their element and the component methods they call', () => {
  const template = `<!-- <button (click)="hidden()"> -->
    <form (ngSubmit)="submit(form.value)"><input [(ngModel)]="name" (keyup.enter)="this.search($event)"></form>
    <app-list on-picked='pick($event); log.write(1)'></app-list>`
  assert.deepEqual(
    eventBindings(template).map(binding => [binding.event, binding.element, handlerCalls(binding.handler)]),
    [
      ['ngSubmit', 'form', ['submit']],
      ['keyup.enter', 'input', ['search']],
      ['picked', 'app-list', ['pick']],
    ],
  )
})

test('an Angular component is modeled from its template events through its service to the HTTP requests it sends', async t => {
  const root = path.resolve('test/fixtures/typescript', `.run-${randomUUID()}`)
  t.after(() => rm(root, {recursive: true, force: true}))
  const files: Record<string, string> = {
    'tsconfig.json': JSON.stringify({
      compilerOptions: {strict: true, target: 'es2022', experimentalDecorators: true},
      files: ['src/main.ts'],
    }),
    'src/main.ts': `import {FormComponent} from './form.component'\nexport const root = FormComponent\n`,
    'src/http.ts': `export declare class HttpClient { get<T>(url: string): T; post<T>(url: string, body: unknown): T }\n`,
    'src/angular.ts': `export function Component(options: object): ClassDecorator { return () => {} }\nexport function Injectable(options?: object): ClassDecorator { return () => {} }\n`,
    'src/api.service.ts': `import {HttpClient} from './http'
import {Injectable} from './angular'
const base = '/api'
@Injectable()
export class ApiService {
  constructor(private http: HttpClient) {}
  load(id: number) { return this.http.get<string>(\`\${base}/items/\${id}\`) }
  save(body: unknown) { return this.http.post<void>(base + '/items', body) }
}
`,
    'src/site.ts': `const BASE = '/iam'
export async function login(): Promise<boolean> {
  const response = await fetch(\`\${BASE}/api/login\`, {method: 'post'})
  return response.ok
}
async function siteFetch(path: string): Promise<Response> {
  return fetch(\`\${BASE}/api/\${path}\`)
}
async function callApi(path: string): Promise<Response> {
  return siteFetch(path)
}
export async function ping(): Promise<Response> {
  return callApi('ping')
}
`,
    'src/form.component.ts': `import {Component} from './angular'
import {ApiService} from './api.service'
import {login} from './site'
@Component({selector: 'app-form', templateUrl: './form.component.html'})
export class FormComponent {
  name = ''
  saved = false
  constructor(private api: ApiService) {}
  ngOnInit() { this.api.load(1); void login() }
  submit() { this.api.save(this.name); this.saved = true }
}
`,
    'src/form.component.html': `<form (ngSubmit)="submit()"><input [(ngModel)]="name"></form>\n`,
  }
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), {recursive: true})
    await writeFile(path.join(root, file), text)
  }
  const context: HelperContext = {
    extractor: 'typescript-code-model',
    files: Object.keys(files),
    input: {
      protocolVersion: 0,
      projection: {
        id: 'test',
        definition: {id: 'test', extractor: 'typescript-code-model', renderer: 'graph', inputs: {tsconfig: 'tsconfig.json'}},
      },
      repository: {root, mode: 'materialized', revision: {kind: 'working-tree', ref: 'WORKTREE', commit: 'fixture', dirty: false}},
      capabilities: {trusted: false, network: false},
    },
  }
  const extraction = await collectTypeScript(context)
  assert.deepEqual(extraction.vocabularies, ['code-model/v0'])
  const entity = (id: string): Entity | undefined => extraction.entities.find(item => item.id === id)
  const edge = (kind: string, from: string, to: string): Relationship | undefined =>
    extraction.relationships.find(item => item.kind === kind && item.from === from && item.to === to)
  const form = 'src/form.component.ts#FormComponent'
  const api = 'src/api.service.ts#ApiService'
  assert.equal(entity(`ts:T:${form}`)?.data?.decorator, 'Component')
  assert.deepEqual(entity(`ts:M:${form}.submit`)?.data?.triggers, ['(ngSubmit) <form>'])
  assert.equal(entity(`ts:M:${form}.ngOnInit`)?.data?.entry, 'ui')
  assert.equal(entity(`ts:M:${api}.load`)?.data?.entry, undefined)
  const sourceHash: unknown = entity(`ts:M:${form}.submit`)?.data?.sourceHash
  assert.ok(typeof sourceHash === 'string' && /^[0-9a-f]{16}$/u.test(sourceHash))
  assert.ok(edge('calls', `ts:M:${form}.submit`, `ts:M:${api}.save`), 'a call through an injected service resolves')
  assert.ok(edge('sets', `ts:M:${form}.submit`, `ts:P:${form}.saved`))
  assert.ok(edge('reads', `ts:M:${form}.submit`, `ts:P:${form}.name`))
  assert.ok(edge('holds', `ts:T:${form}`, `ts:T:${api}`), 'a constructor parameter property is a data member')
  const externals = extraction.entities
    .filter(item => item.kind === 'external')
    .map(item => item.label)
    .toSorted()
  assert.deepEqual(externals, [
    'GET /api/items/1',
    'GET /api/items/{id}',
    'GET /iam/api/ping',
    'GET /iam/api/{path}',
    'POST /api/items',
    'POST /iam/api/login',
  ])
  assert.ok(
    edge('contacts', `ts:M:${form}.ngOnInit`, `ts:M:${form}.ngOnInit:external:http:GET /api/items/1:0`),
    'a caller passing a constant sends the request with it',
  )
  const relayed = extraction.entities.find(item => item.label === 'GET /iam/api/ping')
  assert.ok(relayed, 'the request an address is relayed to is extracted')
  assert.equal(relayed.data?.via, 'ts:M:src/site.ts#callApi', 'an address passed through two wrappers is recorded where it is written')
  assert.ok(edge('contacts', 'ts:M:src/site.ts#ping', relayed.id))
  assert.equal(entity('ts:T:src/site.ts')?.data?.typeKind, 'module', 'a file with top-level functions is a module')
  assert.ok(edge('calls', `ts:M:${form}.ngOnInit`, 'ts:M:src/site.ts#login'), 'an imported function is called')
  assert.ok(edge('reads', 'ts:M:src/site.ts#login', 'ts:P:src/site.ts#BASE'))
  assert.ok(edge('contacts', `ts:M:${api}.load`, `ts:M:${api}.load:external:http:GET /api/items/{id}:0`))
})

/** Writes `files` under a fresh directory and extracts their code model through the tsconfig `tsconfig`. */
async function modelOf(t: {after: (fn: () => Promise<void>) => void}, files: Record<string, string>, tsconfig: string) {
  const root = path.resolve('test/fixtures/typescript', `.run-${randomUUID()}`)
  t.after(() => rm(root, {recursive: true, force: true}))
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), {recursive: true})
    await writeFile(path.join(root, file), text)
  }
  const context: HelperContext = {
    extractor: 'typescript-code-model',
    files: Object.keys(files),
    input: {
      protocolVersion: 0,
      projection: {id: 'test', definition: {id: 'test', extractor: 'typescript-code-model', renderer: 'graph', inputs: {tsconfig}}},
      repository: {root, mode: 'materialized', revision: {kind: 'working-tree', ref: 'WORKTREE', commit: 'fixture', dirty: false}},
      capabilities: {trusted: false, network: false},
    },
  }
  const extraction = await collectTypeScript(context)
  return {
    root,
    text: JSON.stringify(extraction),
    entity: (id: string): Entity | undefined => extraction.entities.find(item => item.id === id),
    edge: (kind: string, from: string, to: string): Relationship | undefined =>
      extraction.relationships.find(item => item.kind === kind && item.from === from && item.to === to),
    labels: (kind: string) =>
      extraction.entities
        .filter(item => item.kind === kind)
        .map(item => item.label)
        .toSorted(),
  }
}

test('a type from a module the file does not import names no host directory', async t => {
  const {root, text, entity} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({compilerOptions: {strict: true, target: 'es2022'}, include: ['src']}),
      'src/user.ts': 'export class User { name = "" }\n',
      'src/factory.ts': 'import {User} from "./user"\nexport function make() { return new User() }\n',
      'src/shop.ts': 'import {make} from "./factory"\nexport class Shop { owner = make()\n  first() { return [make()] } }\n',
    },
    'tsconfig.json',
  )
  assert.equal(text.includes(root) || text.includes(root.split(path.sep).join('/')), false)
  assert.equal(entity('ts:P:src/shop.ts#Shop.owner')?.data?.type, 'User')
  assert.equal(entity('ts:M:src/shop.ts#Shop.first')?.data?.returns, 'User[]')
})

test('a Vue component script is read at its own positions, and its template events and tags', () => {
  const component =
    '<template>\n  <ArticleList @select="open" />\n  <button @click.prevent="save(item)">Save</button>\n</template>\n<script setup lang="ts">\nconst a = 1\n</script>\n'
  const script = vueScript(component)
  assert.equal(script.length, component.length)
  assert.equal(script.split('\n')[5], 'const a = 1')
  assert.equal(script.split('\n')[1]?.trim(), '')
  assert.deepEqual(
    vueBindings(component).map(binding => [binding.event, binding.element, vueHandlerCalls(binding.handler)]),
    [
      ['select', 'articlelist', ['open']],
      ['click', 'button', ['save']],
    ],
  )
  assert.deepEqual(vueTags('<div><article-preview v-for="a in list" /></div>'), ['div', 'article-preview'])
})

test("a Vue template's bindings and interpolations name what they use, without strings, members or object keys", () => {
  const template = `<main :class="{active: isActive, [tone]: true}" v-if="ready && !hidden" v-for="(item, i) of list.items" @click="save">
  <p v-text="a ? b : c">{{ format(title) }} {{ 'not.a.name' }} {{ $t('x') }} {{ obj.prop }}</p><!-- {{ commented }} --></main>`
  assert.deepEqual(vueExpressions(template).flatMap(vueNames), [
    'isActive',
    'tone',
    'ready',
    'hidden',
    'list',
    'a',
    'b',
    'c',
    'format',
    'title',
    'obj',
  ])
})

test('a React component is an entry through its events and effects, and renders the components its JSX names', async t => {
  const axios = `export interface AxiosInstance { get<T>(url: string): Promise<T>; post<T>(url: string, body?: unknown): Promise<T> }
declare const axios: AxiosInstance & { create(options: {baseURL: string}): AxiosInstance }
export default axios
`
  const {entity, edge, labels} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({compilerOptions: {strict: true, target: 'es2022', jsx: 'preserve'}, include: ['src']}),
      'src/jsx.d.ts': 'declare namespace JSX { interface IntrinsicElements { [name: string]: unknown } }\n',
      'src/axios.ts': axios,
      'src/api.ts': `import axios from './axios'
const BASE = 'https://api.example.com'
export const api = axios.create({baseURL: BASE})
export function loadArticles() { return api.get<string[]>('/articles') }
export function favorite(slug: string) { return api.post<void>(\`/articles/\${slug}/favorite\`) }
`,
      'src/ArticleList.tsx': `import {favorite} from './api'
export function ArticleList(props: {items: string[]}) {
  return <ul>{props.items.map(item => <li onClick={() => favorite(item)}>{item}</li>)}</ul>
}
`,
      'src/Home.tsx': `import {loadArticles} from './api'
import {ArticleList} from './ArticleList'
declare function useEffect(effect: () => void, deps: unknown[]): void
export const Home = () => {
  useEffect(() => { void loadArticles() }, [])
  return <section><ArticleList items={[]} /></section>
}
`,
    },
    'tsconfig.json',
  )
  const home = 'ts:M:src/Home.tsx#Home'
  const list = 'ts:M:src/ArticleList.tsx#ArticleList'
  assert.equal(entity(home)?.data?.component, 'react')
  assert.deepEqual(entity(home)?.data?.triggers, ['useEffect'])
  assert.deepEqual(entity(list)?.data?.triggers, ['(onClick) <li>'])
  assert.ok(edge('calls', home, 'ts:M:src/api.ts#loadArticles'), 'an effect calls its function')
  assert.ok(edge('calls', home, list), 'a component renders the component its JSX names')
  assert.ok(edge('calls', list, 'ts:M:src/api.ts#favorite'), 'a handler declared inside a component is part of the component')
  const externals = labels('external')
  assert.ok(externals.includes('GET https://api.example.com/articles'), 'an instance request starts with its base address')
  assert.ok(externals.includes('POST https://api.example.com/articles/{slug}/favorite'))
  assert.equal(entity('ts:M:src/api.ts#loadArticles:external:http:GET https://api.example.com/articles:0')?.data?.assembly, 'axios')
})

test('a Vue component setup runs its script and renders its children; its template events call its functions', async t => {
  const {entity, edge} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler'},
        include: ['src/**/*'],
      }),
      'src/vue.ts':
        'export function onMounted(hook: () => void): void {}\nexport function ref<T>(value: T): {value: T} { return {value} }\n',
      'src/client.ts': `class HttpClient {
  request(config: {path: string; method: string}): Promise<unknown> { return fetch(config.path, {method: config.method}) }
}
export class Api extends HttpClient {
  articles = {
    getArticle: (slug: string) => this.request({path: \`/articles/\${slug}\`, method: 'GET'}),
  }
}
export const api = new Api()
`,
      'src/api.ts': `export async function loadArticles(): Promise<string[]> { return (await fetch('/api/articles')).json() }
export async function remove(slug: string): Promise<void> { await fetch(\`/api/articles/\${slug}\`, {method: 'DELETE'}) }
`,
      'src/components/ArticlePreview.vue': `<template>
  <article :class="tone(props.slug)"><button @click="removeArticle">Delete</button></article>
</template>

<script setup lang="ts">
import {remove} from '../api'
const props = defineProps<{slug: string}>()
async function removeArticle() {
  await remove(props.slug)
}
function tone(slug: string) { return slug ? 'on' : 'off' }
declare function defineProps<T>(): T
</script>
`,
      'src/pages/Home.vue': `<template>
  <div>
    <article-preview v-for="slug in articles.value" :slug="slug" />
  </div>
</template>

<script setup lang="ts">
import {onMounted, ref} from '../vue'
import {loadArticles} from '../api'
import {api} from '../client'
import ArticlePreview from '../components/ArticlePreview.vue'
const articles = ref<string[]>([])
void api.articles.getArticle('welcome')
onMounted(async () => {
  articles.value = await loadArticles()
})
</script>
`,
    },
    'tsconfig.json',
  )
  const home = 'ts:M:src/pages/Home.vue#setup'
  const preview = 'ts:M:src/components/ArticlePreview.vue'
  assert.equal(entity('ts:T:src/pages/Home.vue')?.data?.component, 'vue')
  assert.deepEqual(entity(home)?.data?.triggers, ['onMounted', 'setup'])
  assert.ok(edge('calls', home, 'ts:M:src/api.ts#loadArticles'), 'setup calls what its hooks call')
  assert.ok(edge('calls', home, `${preview}#setup`), 'a kebab-case tag renders the component imported in PascalCase')
  assert.deepEqual(entity(`${preview}#removeArticle`)?.data?.triggers, ['(@click) <button> Delete'])
  assert.ok(edge('calls', `${preview}#removeArticle`, 'ts:M:src/api.ts#remove'))
  assert.ok(edge('calls', `${preview}#setup`, `${preview}#tone`), 'a function a binding calls is called by setup')
  const endpoint = 'ts:M:src/client.ts#Api.articles.getArticle'
  assert.equal(entity(endpoint)?.label, 'articles.getArticle', 'a function a class property groups is a member')
  assert.ok(edge('calls', home, endpoint), 'a call through the group resolves')
  assert.ok(entity(`${endpoint}:external:http:GET /articles/{slug}:0`), 'a request config names its path and method')
  const evidence = entity(`${preview}#removeArticle`)?.evidence?.[0]
  assert.deepEqual([evidence?.source, evidence?.location?.line], ['src/components/ArticlePreview.vue', 8])
})

test('a Vue component written in Pug binds its events and renders its children as one in HTML does', async t => {
  const {entity, edge} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler'},
        include: ['src/**/*'],
      }),
      'src/api.ts': `export async function send(text: string): Promise<void> { await fetch('/api/messages', {method: 'POST', body: text}) }\n`,
      'src/Icon.vue': `<template lang="pug">\nsvg(:width="size")\n</template>\n<script setup lang="ts">\nconst size = 14\n</script>\n`,
      'src/Composer.vue': `<template lang="pug">
.composer
  //- button(@click="never") Never
  button.send(
    type="button"
    :aria-label="t('chat.send')"
    @click="submit"
  )
    Icon
</template>

<script setup lang="ts">
import {send} from './api'
import Icon from './Icon.vue'
declare function t(key: string): string
async function submit() {
  await send('hi')
}
</script>
`,
    },
    'tsconfig.json',
  )
  const composer = 'ts:M:src/Composer.vue'
  assert.deepEqual(entity(`${composer}#submit`)?.data?.triggers, ['(@click) <button> chat.send'])
  assert.ok(edge('calls', `${composer}#submit`, 'ts:M:src/api.ts#send'))
  assert.ok(edge('calls', `${composer}#setup`, 'ts:M:src/Icon.vue#setup'), 'a tag in Pug renders the component it names')
})

test('route tables give each component the paths it is shown at: nested, lazy and in another file', async t => {
  const {entity} = await modelOf(
    t,
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', experimentalDecorators: true},
        include: ['src/**/*'],
      }),
      'src/angular.ts': 'export function Component(options: object): ClassDecorator { return () => {} }\n',
      'src/home.component.ts': `import {Component} from './angular'\n@Component({template: ''})\nexport class HomeComponent {}\n`,
      'src/shell.component.ts': `import {Component} from './angular'\n@Component({template: ''})\nexport class ShellComponent {}\n`,
      'src/orders.component.ts': `import {Component} from './angular'\n@Component({template: ''})\nexport class OrdersComponent {}\n`,
      'src/admin.routes.ts': `export const ADMIN_ROUTES = [
  {path: 'orders/:id', loadComponent: () => import('./orders.component').then(m => m.OrdersComponent)},
]
`,
      'src/app.routes.ts': `import {HomeComponent} from './home.component'
import {ShellComponent} from './shell.component'
export const routes = [
  {path: '', component: HomeComponent},
  {path: 'admin', component: ShellComponent, loadChildren: () => import('./admin.routes').then(m => m.ADMIN_ROUTES)},
]
`,
      'src/menu.ts': `export const menu = [{path: '/help', label: 'Help'}]\n`,
    },
    'tsconfig.json',
  )
  assert.deepEqual(entity('ts:T:src/home.component.ts#HomeComponent')?.data?.routes, ['/'])
  assert.deepEqual(entity('ts:T:src/shell.component.ts#ShellComponent')?.data?.routes, ['/admin'])
  assert.deepEqual(entity('ts:T:src/orders.component.ts#OrdersComponent')?.data?.routes, ['/admin/orders/:id'])
})
