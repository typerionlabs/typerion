/*
 * A new cell's first lines, which never open in an error. A code cell starts by importing what the
 * nearest cell above it shares, and a query by reading the nearest table above it, each from a cell
 * with no error of its own. With none, it starts blank, which runs and shows nothing. An R cell reads
 * another's names in place, as `cell.<name>::x`, so it starts blank too.
 */

import {tsxLanguage} from '@codemirror/lang-javascript';
import type {CellLanguage} from '@typerionlabs/format';
import {computeSqlTableName, listPythonExports, SQL_CELL_CATALOG} from '@typerionlabs/format/cells';

/*
 * Types.
 */

/** A cell above a new one, as its starter reads it. */
export type StarterCell = {
  readonly name: string;
  readonly language: CellLanguage;
  readonly source: string;
  /** Whether the cell's check or last run failed. */
  readonly isInError: boolean;
};

type SharedName = {readonly name: string; readonly kind: 'value' | 'type'};

type SyntaxNode = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly firstChild: SyntaxNode | null;
  readonly nextSibling: SyntaxNode | null;
  readonly getChild: (name: string) => SyntaxNode | null;
  readonly getChildren: (name: string) => readonly SyntaxNode[];
};

/*
 * Constants.
 */

/** A data cell's first table: a column of names and one of numbers. */
const DATA_STARTER = 'name,value\nfirst,1';

/*
 * Helpers.
 */

/** A new cell's first lines in `language`, from the cells above it, nearest last. */
export function computeCellStarter(language: CellLanguage, cellsAbove: readonly StarterCell[]): string {
  if (language === 'data') {
    return DATA_STARTER;
  }
  if (language === 'sql') {
    return computeQueryStarter(cellsAbove);
  }
  if (language !== 'ts' && language !== 'py') {
    return '';
  }
  const source = cellsAbove
    .toReversed()
    .filter(cell => !cell.isInError)
    .map(cell => ({name: cell.name, exports: listShares(cell)}))
    .find(cell => cell.exports.some(shared => language === 'ts' || shared.kind === 'value'));
  if (source === undefined) {
    return '';
  }
  if (language === 'py') {
    const values = source.exports.filter(shared => shared.kind === 'value').map(shared => shared.name);
    return `from cell.${source.name.replaceAll('-', '_')} import ${values.join(', ')}\n\n`;
  }
  const imports = source.exports.map(shared =>
    shared.kind === 'type' ? `type ${shared.name}` : shared.name
  );
  return `import {${imports.join(', ')}} from 'cell:${source.name}';\n\n`;
}

/** A query that reads the nearest table above, a data cell's or another query's, whole. */
function computeQueryStarter(cellsAbove: readonly StarterCell[]): string {
  const table = cellsAbove
    .toReversed()
    .find(cell => !cell.isInError && (cell.language === 'data' || cell.language === 'sql'));
  if (table === undefined) {
    return '';
  }
  return `select *\nfrom ${SQL_CELL_CATALOG}.${computeSqlTableName(table.name)}`;
}

function listShares(cell: StarterCell): readonly SharedName[] {
  if (cell.language === 'py') {
    return listPythonExports(cell.source).map(name => ({name, kind: 'value'}));
  }
  if (cell.language !== 'ts') {
    return [];
  }
  const root = tsxLanguage.parser.parse(cell.source).topNode;
  const declarations = root.getChildren('ExportDeclaration');
  const typeNames = new Set(
    [...children(root)]
      .flatMap(node => {
        const declaration =
          node.name === 'ExportDeclaration'
            ? [...children(node)].find(child => child.name.endsWith('Declaration'))
            : node;
        if (declaration?.name !== 'TypeAliasDeclaration' && declaration?.name !== 'InterfaceDeclaration') {
          return [];
        }
        return declaration.getChildren('TypeDefinition').map(name => cell.source.slice(name.from, name.to));
      })
      .concat(listImportedTypeNames(root, cell.source))
  );
  const ambientNames = new Set(
    [...children(root)].flatMap(node => {
      const ambient = node.name === 'ExportDeclaration' ? node.getChild('AmbientDeclaration') : node;
      if (ambient?.name !== 'AmbientDeclaration') {
        return [];
      }
      return [...children(ambient)].flatMap(declaration => {
        const names =
          declaration.name === 'VariableDeclaration'
            ? listBindingNames(declaration)
            : [
                ...declaration.getChildren('VariableDefinition'),
                ...declaration.getChildren('TypeDefinition')
              ];
        return names.map(name => cell.source.slice(name.from, name.to));
      });
    })
  );
  const shared = declarations.flatMap(node => {
    const syntax = cell.source.slice(node.from, node.to).replaceAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
    if (/^export\s+type\s*\*/.test(syntax)) {
      return [];
    }
    const declaration = [...children(node)].find(child => child.name.endsWith('Declaration'));
    if (declaration?.name === 'AmbientDeclaration' || node.getChild('default') !== null) {
      return [];
    }
    const group = node.getChild('ExportGroup');
    if (group !== null) {
      return cell.source
        .slice(group.from + 1, group.to - 1)
        .split(',')
        .flatMap(entry => {
          const parts = /^\s*(type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(entry);
          if (parts === null || parts[2] === undefined || ambientNames.has(parts[2])) {
            return [];
          }
          const kind =
            parts[1] !== undefined || node.getChild('type') !== null || typeNames.has(parts[2])
              ? 'type'
              : 'value';
          return [{name: parts[3] ?? parts[2], kind} as SharedName];
        });
    }
    return listDeclarationShares(declaration, cell.source);
  });
  return [...new Map(shared.map(name => [name.name, name])).values()];
}

function listDeclarationShares(declaration: SyntaxNode | undefined, source: string): readonly SharedName[] {
  if (declaration === undefined) {
    return [];
  }
  if (declaration.name === 'TypeAliasDeclaration' || declaration.name === 'InterfaceDeclaration') {
    return declaration.getChildren('TypeDefinition').map(name => ({
      name: source.slice(name.from, name.to),
      kind: 'type' as const
    }));
  }
  const definitions =
    declaration.name === 'VariableDeclaration'
      ? listBindingNames(declaration)
      : [...declaration.getChildren('VariableDefinition'), ...declaration.getChildren('TypeDefinition')];
  return definitions.map(name => ({name: source.slice(name.from, name.to), kind: 'value' as const}));
}

function* children(node: SyntaxNode): IterableIterator<SyntaxNode> {
  // Linked sibling traversal keeps large declaration scans linear.
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    yield child;
  }
}

function listBindingNames(node: SyntaxNode): readonly SyntaxNode[] {
  return [...children(node)].flatMap(child => {
    if (child.name === 'VariableDefinition') {
      return [child];
    }
    if (child.name === 'ArrayPattern' || child.name === 'ObjectPattern' || child.name === 'PatternProperty') {
      return listBindingNames(child);
    }
    return [];
  });
}

function listImportedTypeNames(root: SyntaxNode, source: string): readonly string[] {
  return root.getChildren('ImportDeclaration').flatMap(declaration => {
    const group = declaration.getChild('ImportGroup');
    if (declaration.getChild('type') !== null) {
      const bindings = [
        ...declaration.getChildren('VariableDefinition'),
        ...(group?.getChildren('VariableDefinition') ?? [])
      ];
      return bindings.map(name => source.slice(name.from, name.to));
    }
    if (group === null) {
      return [];
    }
    const entries = [...children(group)];
    return entries.flatMap((entry, index) => {
      if (entry.name !== 'type') {
        return [];
      }
      const binding = entries
        .slice(index + 1)
        .find(candidate => candidate.name === 'VariableDefinition' || candidate.name === ',');
      return binding?.name === 'VariableDefinition' ? [source.slice(binding.from, binding.to)] : [];
    });
  });
}
