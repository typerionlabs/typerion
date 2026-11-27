import {parser} from '@lezer/javascript';

import type {ProblemFix, TypeScriptDiagnostic} from '#/types/compile.ts';

/*
 * Types.
 */

type SyntaxNode = ReturnType<typeof typeScriptParser.parse>['topNode'];
type SliderUse = {readonly name: string; readonly kind: 'named' | 'namespace'};

/*
 * Constants.
 */

const typeScriptParser = parser.configure({dialect: 'ts jsx'});
const ARGUMENT_COUNT_CODE = 2554;
const SLIDER_MESSAGE =
  'Typerion’s `slider` takes one options object, as in `slider({min: 0, max: 100, value: 50})`, not Observable’s two arguments.';
const OPTION_NAMES: Readonly<Record<string, true>> = {
  value: true,
  step: true,
  label: true,
  unit: true,
  scale: true,
  reverse: true
};

/*
 * Helpers.
 */

/** Rewords only an existing argument-count error on the built-in slider, never a package’s API. */
export function describeObservableSlider(
  diagnostic: TypeScriptDiagnostic,
  source: string
): {readonly message: string; readonly fixes: readonly ProblemFix[]} | undefined {
  if (diagnostic.code !== ARGUMENT_COUNT_CODE) {
    return undefined;
  }
  const root = typeScriptParser.parse(source).topNode;
  const call = findCall(root.resolveInner(diagnostic.pos));
  const callee = call?.firstChild;
  const args = call?.getChild('ArgList');
  if (callee == null || args == null || !checkIsSlider(root, callee, source)) {
    return undefined;
  }
  const values = readArguments(args);
  if (values.length !== 2) {
    return undefined;
  }
  return {message: SLIDER_MESSAGE, fixes: computeSliderFix(args, values, source)};
}

function findCall(node: SyntaxNode): SyntaxNode | undefined {
  if (node.name === 'CallExpression') {
    return node;
  }
  return node.parent === null ? undefined : findCall(node.parent);
}

function checkIsSlider(root: SyntaxNode, callee: SyntaxNode, source: string): boolean {
  const use = readSliderUse(callee, source);
  if (use === undefined) {
    return false;
  }
  const imported = root
    .getChildren('ImportDeclaration')
    .flatMap(declaration => readSliderImports(declaration, use.kind, source))
    .find(definition => source.slice(definition.from, definition.to) === use.name);
  return imported !== undefined && checkIsUnshadowed(root, imported, source);
}

function readSliderUse(callee: SyntaxNode, source: string): SliderUse | undefined {
  if (callee.name === 'VariableName') {
    return {name: source.slice(callee.from, callee.to), kind: 'named'};
  }
  const binding = callee.firstChild;
  const property = callee.getChild('PropertyName');
  if (callee.name !== 'MemberExpression' || binding?.name !== 'VariableName' || property === null) {
    return undefined;
  }
  if (source.slice(property.from, property.to) !== 'slider') {
    return undefined;
  }
  return {name: source.slice(binding.from, binding.to), kind: 'namespace'};
}

function readSliderImports(
  declaration: SyntaxNode,
  kind: SliderUse['kind'],
  source: string
): readonly SyntaxNode[] {
  const module = declaration.getChild('String');
  if (module === null || declaration.getChild('type') !== null) {
    return [];
  }
  if (source.slice(module.from + 1, module.to - 1) !== 'typerion:input') {
    return [];
  }
  if (kind === 'namespace') {
    const definition = declaration.getChild('VariableDefinition');
    return declaration.getChild('Star') !== null && definition !== null ? [definition] : [];
  }
  const definitions = declaration.getChild('ImportGroup')?.getChildren('VariableDefinition') ?? [];
  return definitions.filter(definition => checkIsSliderImport(definition, source));
}

function checkIsSliderImport(definition: SyntaxNode, source: string): boolean {
  if (definition.prevSibling?.name === 'as') {
    const original = definition.prevSibling.prevSibling;
    return original !== null && source.slice(original.from, original.to) === 'slider';
  }
  return source.slice(definition.from, definition.to) === 'slider' && definition.prevSibling?.name !== 'type';
}

/** An ambiguous binding costs only this optional guidance, so leave shadowed uses to TypeScript. */
function checkIsUnshadowed(root: SyntaxNode, imported: SyntaxNode, source: string): boolean {
  const name = source.slice(imported.from, imported.to);
  const cursor = root.cursor();
  do {
    if (
      cursor.name === 'VariableDefinition' &&
      cursor.from !== imported.from &&
      source.slice(cursor.from, cursor.to) === name
    ) {
      return false;
    }
  } while (cursor.next());
  return true;
}

function readArguments(args: SyntaxNode): readonly SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  const cursor = args.cursor();
  if (!cursor.firstChild()) {
    return nodes;
  }
  do {
    if (!['(', ')', ',', 'LineComment', 'BlockComment'].includes(cursor.name)) {
      nodes.push(cursor.node);
    }
  } while (cursor.nextSibling());
  return nodes;
}

/** An explicit starting value is required, so the fix never invents Observable’s default. */
function computeSliderFix(
  args: SyntaxNode,
  values: readonly SyntaxNode[],
  source: string
): readonly ProblemFix[] {
  if (!checkCanRewrite(args)) {
    return [];
  }
  const range = readSliderRange(values[0]!, source);
  const options = readSliderOptions(values[1]!, source);
  if (range === undefined || options === undefined) {
    return [];
  }
  return [
    {
      kind: 'edit',
      title: 'Use slider options object',
      edits: [
        {
          from: values[0]!.from,
          to: values[1]!.to,
          insert: `{min: ${range.min}, max: ${range.max}, ${options}}`
        }
      ]
    }
  ];
}

function checkCanRewrite(args: SyntaxNode): boolean {
  const cursor = args.cursor();
  do {
    if (cursor.type.isError || cursor.name === 'LineComment' || cursor.name === 'BlockComment') {
      return false;
    }
  } while (cursor.next());
  return true;
}

function readSliderRange(range: SyntaxNode, source: string) {
  if (range.name !== 'ArrayExpression') {
    return undefined;
  }
  const bounds = readArguments(range).filter(node => node.name !== '[' && node.name !== ']');
  const separators = range.getChildren(',');
  const hasTwoBounds =
    separators.length === 1 || (separators.length === 2 && range.lastChild?.prevSibling?.name === ',');
  if (bounds.length !== 2 || !hasTwoBounds || bounds.some(node => node.name === 'Spread')) {
    return undefined;
  }
  return {
    min: source.slice(bounds[0]!.from, bounds[0]!.to),
    max: source.slice(bounds[1]!.from, bounds[1]!.to)
  };
}

function readSliderOptions(options: SyntaxNode, source: string): string | undefined {
  if (options.name !== 'ObjectExpression') {
    return undefined;
  }
  const entries = readArguments(options).filter(node => node.name !== '{' && node.name !== '}');
  if (entries.some(node => node.name !== 'Property' || node.getChild(':') === null)) {
    return undefined;
  }
  const names = entries.map(property => {
    const name = property.getChild('PropertyDefinition');
    return name === null ? undefined : source.slice(name.from, name.to);
  });
  if (
    !names.includes('value') ||
    !names.every(name => name !== undefined && Object.hasOwn(OPTION_NAMES, name))
  ) {
    return undefined;
  }
  return source.slice(options.from + 1, options.to - 1).trim();
}
