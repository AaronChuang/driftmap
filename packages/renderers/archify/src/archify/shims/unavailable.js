// A Node built-in archify's renderer imports but never calls when it lays out a diagram in the browser: any use fails
// loudly, naming what was reached.
const fail = name => () => {
  throw new Error(`archify reached ${name}, which isn't available in the browser`)
}
const unavailable = moduleName =>
  new Proxy(function () {}, {
    get: (_target, key) => (key === '__esModule' ? false : unavailable(`${moduleName}.${String(key)}`)),
    apply: (_target, _this, _arguments) => fail(moduleName)(),
    construct: () => fail(moduleName)(),
  })
export default unavailable
