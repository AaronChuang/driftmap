// Builds the code model of a few files written to a scratch directory, removed after the test.
import {mkdir, rm, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {collectTypeScript, type HelperContext} from './support.ts'
import type {Entity, Relationship} from '../src/types.js'

export async function modelOf(t: {after: (fn: () => Promise<void>) => void}, files: Record<string, string>, tsconfig: string) {
  const root = path.resolve('test/fixtures/typescript', `.run-${randomUUID()}`)
  t.after(() => rm(root, {recursive: true, force: true}))
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), {recursive: true})
    await writeFile(path.join(root, file), text)
  }
  const context: HelperContext = {
    extractor: 'typescript-code-model',
    files: Object.keys(files),
    input: {
      protocolVersion: 0,
      projection: {id: 'test', definition: {id: 'test', extractor: 'typescript-code-model', renderer: 'graph', inputs: {tsconfig}}},
      repository: {root, mode: 'materialized', revision: {kind: 'working-tree', ref: 'WORKTREE', commit: 'fixture', dirty: false}},
      capabilities: {trusted: false, network: false},
    },
  }
  const extraction = await collectTypeScript(context)
  return {
    root,
    text: JSON.stringify(extraction),
    entity: (id: string): Entity | undefined => extraction.entities.find(item => item.id === id),
    edge: (kind: string, from: string, to: string): Relationship | undefined =>
      extraction.relationships.find(item => item.kind === kind && item.from === from && item.to === to),
    labels: (kind: string) =>
      extraction.entities
        .filter(item => item.kind === kind)
        .map(item => item.label)
        .toSorted(),
  }
}
