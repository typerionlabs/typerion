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
      if (group === null) {
        return [];
      }
      for (let name = group.firstChild; name !== null; name = name.nextSibling) {
        if (checkIsViewName(name, cell.source, required)) {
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
        }
      }
      return [];
    });
  });
}

/*
 * Helpers.
 */

function checkIsViewName(name: SyntaxNode, source: string, required: readonly string[]): boolean {
  return (
    (name.name === 'VariableName' || name.name === 'VariableDefinition') &&
    name.prevSibling?.name !== 'as' &&
    name.prevSibling?.name !== 'type' &&
    required.includes(source.slice(name.from, name.to))
  );
}
