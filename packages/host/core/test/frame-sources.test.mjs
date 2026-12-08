// A renderer asks for lines of a repository file; its frame answers with what the page's reader returns.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {RendererFrame} from '../dist/frame.js'
import {setRendererSources} from '../dist/frame/sources.js'

const noop = () => undefined

/** A window, its frame's contentWindow, the messages the frame sent its renderer, and a way to answer as the renderer. */
function setup() {
  const listeners = new Set()
  const sent = []
  const contentWindow = {postMessage: data => sent.push(data)}
  const view = {
    location: {href: 'http://host.test/', origin: 'http://host.test'},
    crypto: globalThis.crypto,
    performance: globalThis.performance,
    btoa: globalThis.btoa,
    setTimeout: () => 0,
    clearTimeout: noop,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: noop,
    addEventListener: (type, listener) => type === 'message' && listeners.add(listener),
    removeEventListener: (type, listener) => listeners.delete(listener),
    getComputedStyle: () => ({}),
  }
  const iframe = {
    contentWindow,
    style: {},
    dataset: {},
    attributes: {},
    clientWidth: 800,
    clientHeight: 600,
    isConnected: true,
    setAttribute(name, value) {
      this.attributes[name] = value
    },
    getAttribute(name) {
      return this.attributes[name] ?? null
    },
    removeAttribute: noop,
    addEventListener: noop,
    removeEventListener: noop,
    getBoundingClientRect: () => ({width: 800, height: 600, left: 0, top: 0}),
    remove: noop,
  }
  const container = {ownerDocument: {createElement: () => iframe, defaultView: view}, append: noop}
  const events = []
  const document = {protocolVersion: 0, schema: 'graph/v0', entities: [], relationships: []}
  const init = generation => ({
    projection: {id: 'p', title: 'P', renderer: 'graph'},
    mode: 'extraction',
    extraction: {...document, generation},
    theme: {colorMode: 'light', tokens: {}},
    reducedMotion: false,
    locale: 'en',
  })
  const frame = new RendererFrame({
    container,
    url: '/graph/index.html',
    title: 'Graph',
    init: init(1),
    onEvent: event => events.push(event),
    window: view,
  })
  const channel = new URLSearchParams(new URL(iframe.src ?? frame.iframe.src ?? iframe.attributes.src).hash.slice(1)).get('channel')
  const answer = message => {
    for (const listener of Array.from(listeners)) {
      listener({data: {projections: 0, channel, ...message}, source: contentWindow, origin: 'null'})
    }
  }
  return {frame, events, sent, answer, init}
}

const settled = () =>
  new Promise(resolve => {
    setTimeout(resolve, 0)
  })
const sources = sent => sent.filter(message => message.type === 'source').map(({type, key, text, error}) => ({type, key, text, error}))
const request = {type: 'source-request', key: 's1', side: 'after', path: 'src/Store.cs', from: 3, to: 4}

test("a frame answers a source request with the page reader's lines, or why it has none", async () => {
  const {frame, sent, answer} = setup()
  answer({type: 'ready', capabilities: {changeHighlighting: 'supported'}})
  answer(request)
  await settled()
  assert.deepEqual(sources(sent), [{type: 'source', key: 's1', text: undefined, error: "This host doesn't read repository files"}])

  const asked = []
  setRendererSources(async range => {
    asked.push(range)
    return 'void Save()\n{'
  })
  answer({...request, key: 's2'})
  await settled()
  assert.deepEqual(asked, [{side: 'after', path: 'src/Store.cs', from: 3, to: 4}])
  assert.deepEqual(sources(sent).at(-1), {type: 'source', key: 's2', text: 'void Save()\n{', error: undefined})

  setRendererSources(() => Promise.reject(new Error('No file src/Store.cs at abc1234')))
  answer({...request, key: 's3'})
  await settled()
  assert.deepEqual(sources(sent).at(-1), {type: 'source', key: 's3', text: undefined, error: 'No file src/Store.cs at abc1234'})
  setRendererSources(undefined)
  frame.dispose()
})
