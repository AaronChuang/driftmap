// A Node built-in archify's renderer imports but never calls when it lays out a diagram in the browser: any use fails
// loudly, naming what was reached.
const fail = name => () => {
  throw new Error(`archify reached ${name}, which isn't available in the browser`)
}
const unavailable = moduleName =>
  // eslint-disable-next-line prefer-arrow-callback, @typescript-eslint/no-empty-function -- a proxy that is called and constructed needs a function as its target, which an arrow isn't.
  new Proxy(function () {}, {
    get: (_target, key) => (key === '__esModule' ? false : unavailable(`${moduleName}.${String(key)}`)),
    apply: (_target, _this, _arguments) => fail(moduleName)(),
    construct: () => fail(moduleName)(),
  })
export default unavailable
