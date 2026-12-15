// Vite builds a module imported with `?worker&inline` as a worker of its own, inlined, and hands over its constructor.
declare module '*?worker&inline' {
  const InlineWorker: new () => Worker
  export default InlineWorker
}
