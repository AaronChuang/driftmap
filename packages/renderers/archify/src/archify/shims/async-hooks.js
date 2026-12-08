// `node:async_hooks` for archify in the browser: its diagnostics are recorded synchronously, so a stack suffices.
export class AsyncLocalStorage {
  #store = undefined
  run(store, callback, ...args) {
    const previous = this.#store
    this.#store = store
    try {
      return callback(...args)
    } finally {
      this.#store = previous
    }
  }
  getStore() {
    return this.#store
  }
}
export default {AsyncLocalStorage}
