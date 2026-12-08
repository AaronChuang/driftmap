// Archify's renderer reads a few `process` fields (its quality profile from the environment, the platform); the
// browser has no `process`, so the renderer gets an empty one before archify's modules load.
globalThis.process ??= {env: {}, platform: 'browser', argv: [], pid: 0, cwd: () => '/'}
