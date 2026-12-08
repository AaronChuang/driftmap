// `node:url` for archify in the browser: a module URL's path, which is how it names its locale catalogs.
export const fileURLToPath = url => decodeURIComponent(new URL(String(url)).pathname)
export const pathToFileURL = path => new URL(`file://${path}`)
export default {fileURLToPath, pathToFileURL}
