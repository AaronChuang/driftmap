// `node:fs` for archify in the browser: its locale catalogs, read by name, and nothing else.
import manifest from '../../../vendor/archify/locales/manifest.json' with {type: 'json'}
import en from '../../../vendor/archify/locales/en.json' with {type: 'json'}
import zhTW from '../../../vendor/archify/locales/zh-TW.json' with {type: 'json'}
import unavailable from './unavailable.js'

const catalogs = {'manifest.json': manifest, 'en.json': en, 'zh-TW.json': zhTW}

export function readFileSync(path) {
  const text = String(path)
  const name = text.split('/').pop()
  if (text.includes('/locales/') && Object.hasOwn(catalogs, name)) return JSON.stringify(catalogs[name])
  throw new Error(`archify read ${text}, which isn't available in the browser`)
}

export function existsSync() {
  return false
}

const fs = new Proxy({readFileSync, existsSync}, {get: (target, key) => target[key] ?? unavailable(`node:fs.${String(key)}`)})
export default fs
export const promises = unavailable('node:fs.promises')
