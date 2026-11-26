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

/** A DOM view must exist before code can use the imported element. */
export function computeMissingViewProblems(cells: readonly Cell[]): readonly SourceProblem[] {
  return cells.flatMap(cell => {
    if (cell.language !== 'ts' || cell.shell !== undefined) {
      return [];
    }
    const root = typeScriptParser.parse(cell.source).topNode;
    return root.getChildren('ImportDeclaration').flatMap(declaration => {
      const module = declaration.getChild('String');
      if (
        module === null ||
        cell.source.slice(module.from + 1, module.to - 1) !== 'typerion:view' ||
        declaration.getChild('type') !== null
      ) {
        return [];
      }
      const group = declaration.getChild('ImportGroup');
      if (group === null) {
        return [];
      }
      for (let name = group.firstChild; name !== null; name = name.nextSibling) {
        if (checkIsViewName(name, cell.source)) {
          return [
            {
              cell: cell.name,
              span: {from: name.from, to: name.to},
              severity: 'error',
              code: 'missing-html-view',
              message:
                'This cell has no HTML view. Choose Add HTML view to create its HTML tab with <div data-view></div>, then run the cell.',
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

function checkIsViewName(name: SyntaxNode, source: string): boolean {
  return (
    (name.name === 'VariableName' || name.name === 'VariableDefinition') &&
    name.prevSibling?.name !== 'as' &&
    name.prevSibling?.name !== 'type' &&
    source.slice(name.from, name.to) === 'view'
  );
}
