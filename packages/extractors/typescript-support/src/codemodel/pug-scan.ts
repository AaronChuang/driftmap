// Scanning Pug's attribute lists and inline tags, which hold JavaScript: brackets closed past quoted strings, and an
// attribute list's commas read as the spaces HTML separates attributes by.

const CLOSERS: Record<string, string> = {'(': ')', '[': ']', '{': '}'}

/** Where the bracket at `start` closes, past quoted strings and other brackets; -1 if it never does. */
export function closing(text: string, start: number): number {
  const expected: string[] = []
  let quote: string | undefined
  for (let at = start; at < text.length; at++) {
    const character = text.charAt(at)
    if (quote !== undefined) {
      if (character === '\\') at++
      else if (character === quote) quote = undefined
    } else if (character === '"' || character === "'" || character === '`') {
      quote = character
    } else if (character in CLOSERS) {
      expected.push(CLOSERS[character] ?? '')
    } else if (character === expected.at(-1)) {
      expected.pop()
      if (expected.length === 0) return at
    }
  }
  return -1
}

/** An attribute list as HTML attributes: Pug separates them by commas as well as spaces. */
export function attributesOf(list: string): string {
  let result = ''
  let depth = 0
  let quote: string | undefined
  for (let at = 0; at < list.length; at++) {
    const character = list.charAt(at)
    if (quote !== undefined) {
      if (character === '\\') {
        result += character + list.charAt(at + 1)
        at++
        continue
      }
      if (character === quote) quote = undefined
    } else if (character === '"' || character === "'" || character === '`') {
      quote = character
    } else if (character in CLOSERS) {
      depth++
    } else if (character === ')' || character === ']' || character === '}') {
      depth--
    } else if (character === ',' && depth === 0) {
      result += ' '
      continue
    }
    result += character
  }
  return result.trim()
}
