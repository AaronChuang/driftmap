import path from 'node:path'
import type {Extraction} from './types.js'
import type {ExtractorContext} from './shared.js'
import {selectTypeScript} from './compiler.js'
import {loadTypeScript, startDirectory} from './toolchain.js'
import {inputs} from './typescript/model.js'
import {projectFor} from './typescript/project.js'
import {codeModel} from './codemodel/model.js'

/**
 * A TypeScript project's own classes and members and how they use each other (`code-model/v0`), read with the
 * repository's own compiler from the program its `inputs.tsconfig` selects, without running it.
 */
export async function collectCodeModel(context: ExtractorContext): Promise<Extraction> {
  const configured = inputs(context).tsconfig
  if (typeof configured !== 'string' || !configured.trim()) throw new Error('typescript-code-model requires `inputs.tsconfig`')
  // The compiler comes from the directory owning the configuration, as the project's own build resolves it.
  selectTypeScript(
    loadTypeScript(context.toolchain, startDirectory(context.toolchain, path.posix.dirname(configured)), context.extractor).ts,
  )
  // Type errors don't change what the code calls; the checker computes the types it is asked for.
  return codeModel(await projectFor(context, {check: false, vue: true}))
}
