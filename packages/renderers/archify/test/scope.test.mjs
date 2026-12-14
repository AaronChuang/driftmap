import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildArchitectureModel, childrenOf} from '../node_modules/.cache/test/architecture.js'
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

test('a scope chosen on the change summary or the analysis opens in the architecture; other diagrams stay', () => {
  const fromSummary = change(initialView(true), scoping(controllers))
  assert.deepEqual([fromSummary.tab, fromSummary.scope], ['architecture', controllers])
  const fromAnalysis = change({...initialView(false), tab: 'analysis'}, scoping(services))
  assert.deepEqual([fromAnalysis.tab, fromAnalysis.scope], ['architecture', services])
  assert.equal(change({...initialView(false), tab: 'class'}, scoping(services)).tab, 'class')
})

test('in a comparison each project and namespace counts how many of its types changed', () => {
  const namespaces = childrenOf(models.structure, {level: 'project', project: web}, false)
  assert.deepEqual(
    namespaces.map(each => [each.label, each.types, each.changedTypes]),
    [
      ['Web.Controllers', 1, 0],
      ['Web.Services', 2, 1],
    ],
  )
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

test('going back to the analysis returns to the finding it left', () => {
  const shown = change({...initialView(false), tab: 'analysis'}, () => ({finding: 'cycle\nnamespace\nOne'}))
  const left = change(shown, scoping(controllers))
  assert.equal(left.tab, 'architecture')
  const back = viewReducer(left, {type: 'back'})
  assert.deepEqual([back.tab, back.finding], ['analysis', 'cycle\nnamespace\nOne'])
})

test('the entry views share their entry, and choosing another is a step back returns from, in the slices as elsewhere', () => {
  const first = change({...initialView(false), tab: 'slices'}, () => ({entryChosen: 'one'}))
  const second = change(first, () => ({entryChosen: 'two'}))
  assert.equal(second.history.length, first.history.length + 1)
  const back = viewReducer(second, {type: 'back'})
  assert.deepEqual([back.tab, back.entryChosen], ['slices', 'one'])
  const switched = change(second, () => ({tab: 'dataflow'}))
  assert.equal(switched.entryChosen, 'two', 'switching views keeps the entry')
})
