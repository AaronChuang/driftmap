import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildArchitectureModel} from '../node_modules/.cache/test/architecture.js'
import {buildDatabaseModel} from '../node_modules/.cache/test/database.js'
import {buildModel} from '../node_modules/.cache/test/model.js'
import {insideOf, keepingInScope, scopeCounts} from '../node_modules/.cache/test/scope.js'
import {buildSequenceModel} from '../node_modules/.cache/test/sequence.js'
import {initialView, scoping, showingClass, viewReducer} from '../node_modules/.cache/test/view-state.js'

const row = (id, kind, label, data = {}, status = 'unchanged', ends = {}) => ({id, kind, label, data, status, ...ends})
const web = 'src/Web/Web.csproj'
const controllers = {level: 'namespace', project: web, namespace: 'Web.Controllers'}
const services = {level: 'namespace', project: web, namespace: 'Web.Services'}

const entities = [
  row('Ctl', 'type', 'AuthController', {project: web, namespace: 'Web.Controllers'}),
  row('Svc', 'type', 'AuthService', {project: web, namespace: 'Web.Services'}, 'modified'),
  row('Mail', 'type', 'MailService', {project: web, namespace: 'Web.Services'}),
]
const models = {
  structure: buildArchitectureModel(entities, []),
  flows: buildSequenceModel(entities, [], true),
  database: buildDatabaseModel(entities, []),
  code: buildModel(entities, []),
}
const change = (state, made) => viewReducer(state, {type: 'change', change: keepingInScope(models, made)})

test("a scope holds its project's or namespace's types, and counts them per diagram", () => {
  const inside = insideOf(models, services)
  assert.deepEqual(['Ctl', 'Svc', 'Mail'].filter(inside), ['Svc', 'Mail'])
  assert.ok(insideOf(models, {level: 'projects'})('anything'))
  const counts = scopeCounts(models, services, true)
  assert.deepEqual(counts.class, {total: 2, changed: 1})
  assert.deepEqual(counts.architecture, {total: 2, changed: 1})
})

test("a link to a type outside the scope moves the scope to the type's namespace; moving the scope keeps it", () => {
  const atControllers = change(initialView(false), scoping(controllers))
  const linked = change(atControllers, showingClass('Svc'))
  assert.equal(linked.tab, 'class')
  assert.deepEqual(linked.scope, services)
  const inside = change(linked, showingClass('Mail'))
  assert.deepEqual(inside.scope, services)
  const moved = change(inside, scoping(controllers))
  assert.deepEqual(moved.scope, controllers)
  assert.equal(moved.chosen, 'Mail', "the class diagram shows the scope's first type instead, its focus kept for going back")
})

test('back returns to the last place and forward to the one gone back from; a new place clears the way forward', () => {
  const start = initialView(false)
  const first = change(start, scoping(controllers))
  const second = change(first, showingClass('Svc'))
  const back = viewReducer(second, {type: 'back'})
  assert.deepEqual([back.tab, back.scope], ['architecture', controllers])
  const forward = viewReducer(back, {type: 'forward'})
  assert.deepEqual([forward.tab, forward.chosen, forward.scope], ['class', 'Svc', services])
  const elsewhere = change(viewReducer(forward, {type: 'back'}), scoping({level: 'projects'}))
  assert.equal(elsewhere.future.length, 0)
  assert.equal(viewReducer(elsewhere, {type: 'forward'}), elsewhere)
})
