// The frameworks' names the code model knows: what Vue, React and Angular call, and the HTTP clients' methods.

/** Vue's lifecycle and watcher functions: a component's setup registering one runs code later, on Vue's call. */
export const VUE_HOOKS = new Set([
  'onMounted',
  'onBeforeMount',
  'onUpdated',
  'onUnmounted',
  'onBeforeUnmount',
  'onActivated',
  'watch',
  'watchEffect',
])

/** React's effect hooks: a component's effects run after it renders. */
export const REACT_EFFECTS = new Set(['useEffect', 'useLayoutEffect'])

/** axios's methods and the HTTP method each sends; `request` names its own in its config. */
export const AXIOS: Record<string, string | null> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
  head: 'HEAD',
  options: 'OPTIONS',
  request: null,
}

/** Angular lifecycle hooks: the framework calls them, so a flow starts there. */
export const LIFECYCLE = new Set(['ngOnInit', 'ngOnChanges', 'ngDoCheck', 'ngAfterContentInit', 'ngAfterViewInit', 'ngOnDestroy'])

/** `HttpClient` methods and the HTTP method each sends; `request` names its own. */
export const HTTP_CLIENT: Record<string, string | null> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
  head: 'HEAD',
  options: 'OPTIONS',
  jsonp: 'GET',
  request: null,
}
