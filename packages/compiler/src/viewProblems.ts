import {parser} from '@lezer/javascript';
import type {Cell} from '@typerionlabs/format';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

type SyntaxNode = ReturnType<typeof typeScriptParser.parse>['topNode'];

/*
 * Constants.
 */

const typeScriptParser = parser.configure({dialect: 'ts jsx'});

const VIEW_REQUIREMENTS: Readonly<Record<string, readonly string[]>> = {
  'typerion:view': ['view', 'canvas', 'legend', 'caption', 'readout', 'size'],
  'typerion:react': ['mount']
};

/** A shell must exist before a cell can use a helper bound to its view. */
export function computeMissingViewProblems(cells: readonly Cell[]): readonly SourceProblem[] {
  return cells.flatMap(cell => {
    if (cell.language !== 'ts' || cell.shell !== undefined) {
      return [];
    }
    const root = typeScriptParser.parse(cell.source).topNode;
    return root.getChildren('ImportDeclaration').flatMap(declaration => {
      const module = declaration.getChild('String');
      if (module === null || declaration.getChild('type') !== null) {
        return [];
      }
      const specifier = cell.source.slice(module.from + 1, module.to - 1);
      if (!Object.hasOwn(VIEW_REQUIREMENTS, specifier)) {
        return [];
      }
      const required = VIEW_REQUIREMENTS[specifier]!;
      const group = declaration.getChild('ImportGroup');
      const name =
        group === null
          ? findNamespaceViewName(root, declaration, cell.source, required)
          : findViewName(group, cell.source, required);
      if (name === undefined) {
        return [];
      }
      return [
        {
          cell: cell.name,
          span: {from: name.from, to: name.to},
          severity: 'error',
          code: 'missing-html-view',
          message: `${cell.source.slice(name.from, name.to)} needs this cell's HTML view. Add an \`html {for=${cell.name}}\` companion fence with a data-view element, or choose Add HTML view in the editor. Use a canvas element for canvas(). For plain text, export a value and insert it in a text cell.`,
          fixes: [{kind: 'view', title: 'Add HTML view'}]
        }
      ];
    });
  });
}

/*
 * Helpers.
 */

function findViewName(
  group: SyntaxNode,
  source: string,
  required: readonly string[]
): SyntaxNode | undefined {
  const cursor = group.cursor();
  if (!cursor.firstChild()) {
    return undefined;
  }
  do {
    if (checkIsViewName(cursor.node, source, required)) {
      return cursor.node;
    }
  } while (cursor.nextSibling());
  return undefined;
}

function findNamespaceViewName(
  root: SyntaxNode,
  declaration: SyntaxNode,
  source: string,
  required: readonly string[]
): SyntaxNode | undefined {
  const namespace = declaration.getChild('VariableDefinition');
  if (namespace === null || declaration.getChild('Star') === null) {
    return undefined;
  }
  const binding = source.slice(namespace.from, namespace.to);
  const cursor = root.cursor();
  do {
    const property =
      cursor.name === 'MemberExpression' ? findNamespaceProperty(cursor.node, source, binding) : undefined;
    if (property !== undefined && checkIsViewName(property, source, required)) {
      return property;
    }
  } while (cursor.next());
  return undefined;
}

function findNamespaceProperty(member: SyntaxNode, source: string, binding: string): SyntaxNode | undefined {
  const object = member.firstChild;
  if (object?.name !== 'VariableName' || source.slice(object.from, object.to) !== binding) {
    return undefined;
  }
  const property = member.getChild('PropertyName') ?? member.getChild('String');
  return property ?? undefined;
}

function checkIsViewName(name: SyntaxNode, source: string, required: readonly string[]): boolean {
  if (name.prevSibling?.name === 'as' || name.prevSibling?.name === 'type') {
    return false;
  }
  const quoteWidth = name.name === 'String' ? 1 : 0;
  return required.includes(source.slice(name.from + quoteWidth, name.to - quoteWidth));
}
