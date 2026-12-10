// Signatures and types as a class diagram writes them: without namespaces, parameters as `name: Type`.

/** A type without its namespaces: `System.Collections.Generic.List<Shop.Order>` reads `List<Order>`. */
export function shortType(text: unknown): string | undefined {
  return typeof text === 'string' && text ? text.replace(/(?:[A-Za-z_][\w]*\.)+([A-Za-z_][\w]*)/gu, '$1') : undefined
}

/**
 * A signature's parameters as UML writes them, `name: Type`: C# spells them `Type name`, TypeScript already
 * `name: Type`. A cancellation token is left out: nearly every asynchronous method takes one.
 */
export function parametersOf(signature: unknown): string | undefined {
  if (typeof signature !== 'string') return undefined
  const start = signature.indexOf('(')
  const end = signature.lastIndexOf(')')
  if (start < 0 || end < start) return undefined
  return splitTopLevel(signature.slice(start + 1, end))
    .map(parameter => {
      const text = parameter.trim().replace(/\s*=.*$/u, '')
      if (!text || text.includes(':')) return shortType(text) ?? text
      const space = text.lastIndexOf(' ')
      return space < 0 ? (shortType(text) ?? text) : `${text.slice(space + 1)}: ${shortType(text.slice(0, space))}`
    })
    .filter(parameter => !/(?:^|:\s*)CancellationToken\??$/u.test(parameter))
    .join(', ')
}

/** `text` split at commas outside brackets and parentheses. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index++) {
    const character = text[index]
    if (character === '<' || character === '(' || character === '[' || character === '{') depth++
    else if (character === '>' || character === ')' || character === ']' || character === '}') depth--
    else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  if (text.trim()) parts.push(text.slice(start))
  return parts
}
