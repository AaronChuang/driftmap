// `node:path` for archify in the browser: POSIX paths, which is all its layout code joins.
const normalizeParts = parts => {
  const out = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out
}
export const sep = '/'
export const isAbsolute = path => String(path).startsWith('/')
export const normalize = path => (isAbsolute(path) ? '/' : '') + normalizeParts(String(path).split('/')).join('/')
export const join = (...paths) => normalize(paths.filter(Boolean).join('/'))
export const resolve = (...paths) => {
  let resolved = ''
  for (const path of paths.toReversed()) {
    resolved = resolved ? `${path}/${resolved}` : String(path)
    if (isAbsolute(path)) break
  }
  return normalize(isAbsolute(resolved) ? resolved : `/${resolved}`)
}
export const dirname = path => {
  const text = String(path).replace(/\/+$/u, '')
  const index = text.lastIndexOf('/')
  return index < 0 ? '.' : index === 0 ? '/' : text.slice(0, index)
}
export const basename = (path, extension) => {
  const name = String(path).replace(/\/+$/u, '').split('/').pop() ?? ''
  return extension && name.endsWith(extension) ? name.slice(0, -extension.length) : name
}
export const extname = path => {
  const name = basename(path)
  const index = name.lastIndexOf('.')
  return index > 0 ? name.slice(index) : ''
}
export const relative = (from, to) => {
  const a = normalizeParts(resolve(from).split('/'))
  const b = normalizeParts(resolve(to).split('/'))
  let common = 0
  while (common < a.length && a[common] === b[common]) common++
  return [...a.slice(common).map(() => '..'), ...b.slice(common)].join('/')
}
const path = {sep, isAbsolute, normalize, join, resolve, dirname, basename, extname, relative}
path.posix = path
export const posix = path
export default path
