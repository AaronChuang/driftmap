// Copies the built projections CLI to where Tauri bundles it as the app's sidecar: src-tauri/binaries/projections-TRIPLE,
// and Driftmap's own page, which the archify renderer's build makes, beside the start page: src/driftmap.
//   node scripts/sidecar.mjs                  the host's build (packages/cli/dist/projections)
//   node scripts/sidecar.mjs --target TRIPLE  a cross build (packages/cli/dist/TRIPLE/projections)
// Build the CLI first, from the repository's root: npm run build.
import {execFileSync} from 'node:child_process'
import {chmod, copyFile, cp, mkdir, rm, stat} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const {values} = parseArgs({options: {target: {type: 'string'}}})
const host = /^host: (.+)$/mu.exec(execFileSync('rustc', ['-vV'], {encoding: 'utf8'}))?.[1]
const target = values.target ?? host
if (!target) throw new Error('rustc -vV names no host target')

const app = fileURLToPath(new URL('../', import.meta.url))
const root = path.join(app, '../..')
const windows = target.includes('windows')
const executable = `projections${windows ? '.exe' : ''}`
const built = path.join(root, 'packages/cli/dist', ...(values.target ? [target] : []), executable)
try {
  await stat(built)
} catch {
  throw new Error(`${built} is missing: build the CLI first, from the repository's root (npm run build)`)
}
const binaries = path.join(app, 'src-tauri/binaries')
const sidecar = path.join(binaries, `projections-${target}${windows ? '.exe' : ''}`)
await mkdir(binaries, {recursive: true})
// Replace rather than overwrite, so a running app keeps its own copy.
await rm(sidecar, {force: true})
await copyFile(built, sidecar)
await chmod(sidecar, 0o755)
process.stdout.write(`Sidecar: ${path.relative(app, sidecar)}\n`)
const page = path.join(root, 'packages/renderers/archify/driftmap/dist')
try {
  await stat(page)
} catch {
  throw new Error(`${page} is missing: build the workspace first, from the repository's root (npm run build)`)
}
await rm(path.join(app, 'src/driftmap'), {recursive: true, force: true})
await cp(page, path.join(app, 'src/driftmap'), {recursive: true})
process.stdout.write('Page: src/driftmap\n')
