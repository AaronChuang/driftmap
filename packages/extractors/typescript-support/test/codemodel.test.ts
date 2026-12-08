import assert from 'node:assert/strict'
import {mkdir, rm, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {collectTypeScript, type HelperContext} from './support.ts'
import {eventBindings, handlerCalls} from '../src/codemodel/templates.ts'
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
