// What each own member's code does, and where a framework starts a flow from it.
import ts from 'typescript'
import {entries} from './angular-entry.js'
import {isReactComponent} from './declarations.js'
import {Flow} from './flow.js'
import {groupedFunctions} from './groups.js'
import {REACT_EFFECTS} from './frameworks.js'
import {NAMING, shortened, triggerOf} from './labels.js'
import type {Model} from './model.js'
import {holdsFunction, moduleMembers, parameterNames} from './syntax.js'
import {vueComponent} from './vue-entry.js'
import {isVueScript} from './vue.js'

/** The code a class member runs: a property's initializer, or a method's, constructor's or accessor's body. */
function codeOf(member: ts.ClassElement): ts.Node | undefined {
  if (ts.isPropertyDeclaration(member)) return member.initializer
  if (
    ts.isMethodDeclaration(member) ||
    ts.isConstructorDeclaration(member) ||
    ts.isGetAccessorDeclaration(member) ||
    ts.isSetAccessorDeclaration(member)
  ) {
    return member.body
  }
  return undefined
}

/** Records what each own member's body (or initializer) calls, reads, writes and assigns, and where Angular starts flows. */
export async function connect(model: Model, source: ts.SourceFile, checker: ts.TypeChecker): Promise<void> {
  const classes: ts.ClassDeclaration[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node)) classes.push(node)
    if (ts.isModuleDeclaration(node) || ts.isModuleBlock(node) || ts.isSourceFile(node)) ts.forEachChild(node, visit)
  }
  visit(source)
  const vue = isVueScript(source.fileName)
  for (const member of moduleMembers(source)) {
    const id = model.memberId(member)
    // A Vue component's setup runs its variables' initializers: `const {data} = useArticles()` is the component's.
    if (vue && !ts.isFunctionDeclaration(member) && !holdsFunction(member)) continue
    const code = ts.isFunctionDeclaration(member) ? member.body : member.initializer
    if (id && code) new Flow(model, checker, id, parameterNames(member)).walk(code)
    if (id && isReactComponent(member)) reactEntry(model, member, id)
  }
  if (vue) vueComponent(model, source, checker)
  for (const node of classes) {
    for (const member of node.members) {
      for (const grouped of groupedFunctions(member)) {
        const groupedId = model.memberId(grouped)
        if (groupedId) new Flow(model, checker, groupedId, parameterNames(grouped)).walk(grouped.initializer)
      }
      // A group's functions are members of their own; its initializer is nothing else.
      if (groupedFunctions(member).length) continue
      const id = model.memberId(member)
      const code = codeOf(member)
      if (id && code) new Flow(model, checker, id, parameterNames(member)).walk(code)
    }
    await entries(model, node)
  }
}

/**
 * A React component's entry: the events its JSX binds (`onClick` on a `<button>`) and its effects, which start flows
 * through the handlers and effects it declares inside itself.
 */
function reactEntry(model: Model, member: ts.FunctionDeclaration | ts.VariableDeclaration, id: string): void {
  const triggers = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && /^on[A-Z]/u.test(node.name.text)) {
      const element = node.parent.parent
      const opened = ts.isJsxOpeningElement(element) || ts.isJsxSelfClosingElement(element) ? element : undefined
      triggers.add(triggerOf(`(${node.name.text})`, opened?.tagName.getText() ?? '', opened && jsxLabel(opened)))
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && REACT_EFFECTS.has(node.expression.text)) {
      triggers.add(node.expression.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(member)
  if (triggers.size) model.builder.mark(id, {entry: 'ui', triggers: [...triggers].toSorted()})
}

/** The words on a JSX control: its own text and string children, else a naming attribute's string. */
function jsxLabel(element: ts.JsxOpeningElement | ts.JsxSelfClosingElement): string | undefined {
  const parent = element.parent
  const children = ts.isJsxOpeningElement(element) && ts.isJsxElement(parent) ? parent.children : []
  const words = children.map(child => {
    if (ts.isJsxText(child)) return child.text
    return ts.isJsxExpression(child) && child.expression && ts.isStringLiteralLike(child.expression) ? child.expression.text : ''
  })
  const own = shortened(words.join(' '))
  if (own) return own
  for (const name of NAMING) {
    const attribute = element.attributes.properties.find(each => ts.isJsxAttribute(each) && each.name.getText() === name)
    const value = attribute && ts.isJsxAttribute(attribute) ? attribute.initializer : undefined
    if (value && ts.isStringLiteral(value)) return shortened(value.text)
  }
  return undefined
}
