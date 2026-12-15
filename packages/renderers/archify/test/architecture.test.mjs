import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  architectureDiagram,
  buildArchitectureModel,
  childrenOf,
  fitArchitecture,
  trailOf,
} from '../node_modules/.cache/test/architecture.js'
import {cardHolding, projectLabel, projectLanguage} from '../node_modules/.cache/test/architecture-scope.js'

const row = (id, kind, label, data = {}, status = 'unchanged', ends = {}) => ({id, kind, label, data, status, ...ends})
const link = (id, kind, from, to, data = {}, status = 'unchanged') => row(id, kind, '', data, status, {from, to})
const web = 'src/Web/Web.csproj'
const lib = 'src/Lib/Lib.csproj'
const app = 'client/tsconfig.app.json'

// A page requests a web controller, which calls two services in its own project; one of them calls a library and
// runs a statement, the other contacts an outside service through a package.
const entities = [
  row('Page', 'type', 'HomePage', {project: app, namespace: 'client/src/app/home/home.page'}),
  row('page.init', 'member', 'ngOnInit'),
  row('Ctl', 'type', 'AuthController', {project: web, namespace: 'Web.Controllers'}),
  row('ctl.login', 'member', 'Login', {}, 'modified'),
  row('Svc', 'type', 'AuthService', {project: web, namespace: 'Web.Services'}),
  row('svc.run', 'member', 'Run'),
  row('Mail', 'type', 'MailService', {project: web, namespace: 'Web.Services'}),
  row('mail.send', 'member', 'Send'),
  row('Util', 'type', 'Text', {project: lib, namespace: 'Lib'}),
  row('util.clean', 'member', 'Clean'),
  row('sql', 'sql', 'SELECT 1'),
  row('sdk', 'external', 'Sdk: Mail.Send', {category: 'package', assembly: 'Sdk'}),
  row('http', 'external', 'POST /api/login', {category: 'http'}),
]
const relationships = [
  ...[
    ['Page', 'page.init'],
    ['Ctl', 'ctl.login'],
    ['Svc', 'svc.run'],
    ['Mail', 'mail.send'],
    ['Util', 'util.clean'],
  ].map(([from, to], index) => link(`c${index}`, 'contains', from, to)),
  link('r1', 'requests', 'page.init', 'ctl.login', {external: 'http'}),
  link('k1', 'contacts', 'page.init', 'http'),
  link('a1', 'calls', 'ctl.login', 'svc.run', {order: 0}, 'added'),
  link('a2', 'calls', 'ctl.login', 'mail.send', {order: 1}),
  link('a3', 'calls', 'svc.run', 'util.clean', {order: 0}),
  link('a4', 'calls', 'svc.run', 'util.clean', {order: 1}),
  link('s1', 'runs', 'svc.run', 'sql'),
  link('k2', 'contacts', 'mail.send', 'sdk'),
]
const model = buildArchitectureModel(entities, relationships)
const lines = drawn => {
  const label = Object.fromEntries(drawn.diagram.components.map(each => [each.id, each.label]))
  return drawn.diagram.connections.map(each => [label[each.from], label[each.to], each.label, each.variant ?? null, each.change ?? null])
}

test('projects: each pair by how many calls it carries, a request across languages as HTTP, with its changes', () => {
  const drawn = architectureDiagram(model, {level: 'projects'}, {comparing: true})
  assert.deepEqual(lines(drawn).toSorted(), [
    ['Web', 'Lib', '2', null, null],
    ['Web', 'Sdk', '1', 'dashed', null],
    ['Web', '資料庫', '1', null, null],
    ['client', 'Web', 'HTTP · 1', 'emphasis', null],
  ])
  assert.equal(drawn.diagram.components.find(each => each.label === 'Web').change, 'modified')
  assert.ok(!drawn.diagram.components.some(each => each.label.includes('HTTP')), 'the outside call a request stands for is the request')
  assert.deepEqual(drawn.drill.get(drawn.diagram.components.find(each => each.label === 'Web').id), {
    scope: {level: 'project', project: web},
  })
})

test('a project: its namespaces inside a region, what calls in above them, what they call below', () => {
  const drawn = architectureDiagram(model, {level: 'project', project: web}, {comparing: true})
  assert.deepEqual(lines(drawn).toSorted(), [
    ['Web.Controllers', 'Web.Services', '2（+1）', null, 'modified'],
    ['Web.Services', 'Lib', '2', null, null],
    ['Web.Services', 'Sdk', '1', 'dashed', null],
    ['Web.Services', '資料庫', '1', null, null],
    ['client', 'Web.Controllers', 'HTTP · 1', 'emphasis', null],
  ])
  const y = Object.fromEntries(drawn.diagram.components.map(each => [each.label, each.pos[1]]))
  assert.ok(y.client < y['Web.Controllers'] && y['Web.Controllers'] < y['Web.Services'] && y['Web.Services'] < y.Lib && y.Lib < y['資料庫'])
  assert.deepEqual(
    drawn.diagram.boundaries.map(each => [each.label, each.wraps.length]),
    [['Web', 2]],
  )
})

test('a namespace: its types, each leading to its class diagram', () => {
  const drawn = architectureDiagram(model, {level: 'namespace', project: web, namespace: 'Web.Services'})
  const service = drawn.diagram.components.find(each => each.label === 'AuthService')
  assert.deepEqual(drawn.drill.get(service.id), {type: 'Svc'})
  assert.deepEqual(
    childrenOf(model, {level: 'namespace', project: web, namespace: 'Web.Services'}, false).map(each => each.label),
    ['AuthService', 'MailService'],
  )
  assert.deepEqual(
    trailOf({level: 'namespace', project: web, namespace: 'Web.Services'}).map(each => each.label),
    ['全部專案', 'Web', 'Services'],
  )
})

test('a diagram is made to fit: labels Archify finds overlapping are dropped, then blocked lines are spread and left out', () => {
  const made = []
  const fitted = fitArchitecture(
    spacing => {
      made.push(spacing)
      return {
        connections: [
          {from: 'a', to: 'b', label: '1'},
          {from: 'b', to: 'c', label: '2'},
        ],
      }
    },
    diagram => {
      if (diagram.connections[0]?.label) {
        throw Object.assign(new Error('overlap'), {
          archifyDiagnostics: [{code: 'architecture/connection-label-overlap', subject: {collection: 'connections', index: 0}}],
        })
      }
      if (diagram.connections.length > 1) {
        throw Object.assign(new Error('blocked'), {
          archifyDiagnostics: [
            {code: 'layout/constraint', message: '[clean-flow/edge-through-node] architecture connections[1] "b" -> "c" crosses'},
          ],
        })
      }
      return '<svg/>'
    },
  )
  assert.deepEqual(made, [1, 1.8, 2.6])
  assert.deepEqual(fitted, {svg: '<svg/>', unlabelled: 1, omitted: 1, spacing: 2.6})
})

test('a drawing of the same boxes starts at the spacing the level fitted at, and keeps the widest to fall back on', () => {
  const tried = from => {
    const made = []
    const fitted = fitArchitecture(
      spacing => {
        made.push(spacing)
        return {connections: []}
      },
      () => '<svg/>',
      from,
    )
    return [made, fitted.spacing]
  }
  assert.deepEqual(tried(undefined), [[1], 1])
  assert.deepEqual(tried(1.8), [[1.8], 1.8])
  assert.deepEqual(tried(9), [[2.6], 2.6])
})

test("Archify draws a project's diagram with the browser's replacements for Node", async () => {
  const {compileArchitecture} = await import('../vendor/archify/renderers/architecture/architecture-compiler.mjs')
  const {svg} = fitArchitecture(
    spacing => architectureDiagram(model, {level: 'project', project: web}, {comparing: true, spacing}).diagram,
    diagram => {
      const compiled = compileArchitecture(structuredClone(diagram))
      compiled.validateArchitecture()
      return compiled.renderSvg()
    },
  )
  assert.match(svg, /Web\.Services/u)
  assert.match(svg, /data-change="modified"/u)
})

test('in a comparison what changed is kept first, however quiet', () => {
  // Fourteen types call a hub; the one with the fewest calls changed.
  const types = Array.from({length: 14}, (_, index) => index)
  const many = buildArchitectureModel(
    [
      row('Hub', 'type', 'Hub', {project: web, namespace: 'Web.Busy'}),
      row('hub.run', 'member', 'Run'),
      ...types.flatMap(index => [
        row(`T${index}`, 'type', `Caller${index}`, {project: web, namespace: 'Web.Busy'}),
        row(`t${index}.run`, 'member', 'Run', {}, index === 13 ? 'modified' : 'unchanged'),
      ]),
    ],
    [
      link('ch', 'contains', 'Hub', 'hub.run'),
      ...types.flatMap(index => [
        link(`c${index}`, 'contains', `T${index}`, `t${index}.run`),
        ...Array.from({length: 14 - index}, (_, call) => link(`k${index}-${call}`, 'calls', `t${index}.run`, 'hub.run', {order: call})),
      ]),
    ],
  )
  const labels = comparing =>
    architectureDiagram(many, {level: 'namespace', project: web, namespace: 'Web.Busy'}, {comparing}).diagram.components.map(
      each => each.label,
    )
  assert.ok(labels(true).includes('Caller13'))
  assert.ok(!labels(false).includes('Caller13'), 'without a comparison the quietest is folded into the rest')
  const {folded} = architectureDiagram(many, {level: 'namespace', project: web, namespace: 'Web.Busy'})
  const parts = [...folded.values()].flat()
  assert.ok(
    parts.some(part => part.label === 'Caller13' && part.drill?.type === 'T13'),
    'the rest says what it holds, each leading on',
  )
})

test('a component whose lines are all quieter than the drawn ones still keeps its strongest line', () => {
  // Eight types all call each other twice, many more lines than are drawn; one more type calls one of them once.
  const busy = Array.from({length: 8}, (_, index) => index)
  const crowded = buildArchitectureModel(
    [
      ...busy.flatMap(index => [
        row(`B${index}`, 'type', `Busy${index}`, {project: web, namespace: 'Web.Busy'}),
        row(`b${index}.run`, 'member', 'Run'),
      ]),
      row('Q', 'type', 'Quiet', {project: web, namespace: 'Web.Busy'}),
      row('q.run', 'member', 'Run'),
    ],
    [
      ...busy.map(index => link(`c${index}`, 'contains', `B${index}`, `b${index}.run`)),
      link('cq', 'contains', 'Q', 'q.run'),
      ...busy.flatMap(from =>
        busy
          .filter(to => to !== from)
          .flatMap(to => [0, 1].map(call => link(`k${from}-${to}-${call}`, 'calls', `b${from}.run`, `b${to}.run`, {order: call}))),
      ),
      link('kq', 'calls', 'q.run', 'b0.run', {order: 0}),
    ],
  )
  const {diagram, thinned} = architectureDiagram(crowded, {level: 'namespace', project: web, namespace: 'Web.Busy'})
  const quiet = diagram.components.find(each => each.label === 'Quiet')?.id
  assert.ok(thinned > 0, 'some lines are left out')
  assert.ok(
    diagram.connections.some(each => each.from === quiet || each.to === quiet),
    'the quiet type keeps its one line',
  )
  const busy3 = diagram.components.find(each => each.label === 'Busy3')
  assert.match(busy3?.sublabel ?? '', /另 \d+ 條線未畫/u, 'a box says how many of its lines are left out')

  // Focusing a type draws all fourteen of its lines and moves no box.
  const scope = {level: 'namespace', project: web, namespace: 'Web.Busy'}
  assert.deepEqual(architectureDiagram(crowded, scope).diagram.connections, diagram.connections, 'no focus draws what was drawn')
  const key = architectureDiagram(crowded, scope).keys.get(busy3?.id ?? '')
  const onBusy3 = architectureDiagram(crowded, scope, {focus: key})
  const ends = onBusy3.diagram.connections.filter(each => each.from === busy3?.id || each.to === busy3?.id)
  assert.equal(ends.length, 14)
  assert.equal(onBusy3.focused, busy3?.id)
  assert.deepEqual(
    onBusy3.diagram.components.map(each => each.pos),
    diagram.components.map(each => each.pos),
  )
  assert.doesNotMatch(onBusy3.diagram.components.find(each => each.id === busy3?.id)?.sublabel ?? '', /未畫/u)
})

test('a type is framed in its own card, else the card of the project or namespace that holds it', () => {
  const services = {level: 'namespace', project: web, namespace: 'Web.Services'}
  const keys = architectureDiagram(model, services).keys
  const own = cardHolding(model, services, keys, 'Svc')
  assert.equal(keys.get(own), 'type:Svc')
  const controllers = cardHolding(model, services, keys, 'Ctl')
  assert.equal(keys.get(controllers), 'namespace:Web.Controllers')
  const projects = architectureDiagram(model, {level: 'projects'}).keys
  assert.equal(projects.get(cardHolding(model, {level: 'projects'}, projects, 'Mail')), `project:${web}`)
  assert.equal(cardHolding(model, services, keys, 'nowhere'), undefined)
})

test("a project goes by its C# project's name or its build file's folder, tagged with its language", () => {
  assert.equal(projectLabel('src/Moda.Iam.Web/Moda.Iam.Web.csproj'), 'Moda.Iam.Web')
  assert.equal(projectLabel('src/Moda.Onboarding.Web/ClientApp/tsconfig.app.json'), 'ClientApp')
  assert.deepEqual(
    ['a/B.csproj', 'web/tsconfig.json', 'svc/pom.xml', 'tool/pyproject.toml', 'cmd/go.mod', 'x/package.json'].map(projectLanguage),
    ['C#', 'TS', 'Java', 'Python', 'Go', undefined],
  )
})

// The same model deployed as two services built from `src` and `client`, a database, and a cache only Compose wires up.
const deployed = buildArchitectureModel(
  [
    ...entities,
    row('sv-api', 'service', 'api', {name: 'api', directory: 'src'}),
    row('sv-web', 'service', 'web', {name: 'web', directory: 'client'}),
    row('sv-db', 'service', 'db', {name: 'db', image: 'postgres:16'}),
    row('sv-cache', 'service', 'cache', {name: 'cache', image: 'redis:7'}, 'added'),
  ],
  [
    ...relationships,
    link('w1', 'connects', 'sv-api', 'sv-db', {protocols: ['postgresql'], via: ['DB_URL']}),
    link('w2', 'connects', 'sv-api', 'sv-cache', {protocols: ['redis'], via: ['REDIS_URL']}, 'added'),
    link('w3', 'connects', 'sv-web', 'sv-api', {protocols: [], via: ['depends_on']}),
  ],
)

test('services: the top level shows each service, its code calls and the connections its deployment declares', () => {
  const drawn = architectureDiagram(deployed, {level: 'projects'}, {comparing: true})
  assert.deepEqual(lines(drawn).toSorted(), [
    ['api', 'Sdk', '1', 'dashed', null],
    ['api', 'cache', 'Redis', 'emphasis', 'added'],
    ['api', 'db', 'PostgreSQL', 'emphasis', null],
    ['api', '資料庫', '1', null, null],
    ['web', 'api', 'HTTP · 1', 'emphasis', null],
  ])
  assert.deepEqual(
    childrenOf(deployed, {level: 'projects'}, false).map(each => [each.label, each.drill]),
    [
      ['api', {scope: {level: 'projects', service: 'api'}}],
      ['web', {scope: {level: 'projects', service: 'web'}}],
    ],
  )
})

test('services: a service holds the projects built in it, the others outside it', () => {
  const scope = {level: 'projects', service: 'api'}
  assert.deepEqual(
    childrenOf(deployed, scope, false).map(each => each.label),
    ['Lib', 'Web'],
  )
  const drawn = architectureDiagram(deployed, scope)
  assert.ok(lines(drawn).some(([from, to, label]) => from === 'web' && to === 'Web' && label === 'HTTP · 1'))
  assert.deepEqual(
    trailOf({level: 'project', project: web}, deployed.projectService).map(each => each.label),
    ['全部專案', 'api', 'Web'],
  )
})
