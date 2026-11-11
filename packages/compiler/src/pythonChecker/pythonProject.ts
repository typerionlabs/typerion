import type {Cell} from '@typerionlabs/format';
import {listPythonExports} from '@typerionlabs/format/cells';

import type {PythonSharedName} from '#/types/python.ts';

export type PythonProject = {
  readonly files: ReadonlyMap<string, string>;
  readonly sourcePathByCell: ReadonlyMap<string, string>;
  readonly cellNameByModule: ReadonlyMap<string, string>;
  /**
   * The `cell` modules a cell runs with but no stub types: a cell in another language, or a Python
   * module two cells' names share.
   */
  readonly untypedCellModules: ReadonlySet<string>;
  readonly sharedNames: ReadonlyMap<number, PythonSharedName>;
  readonly imports: readonly string[];
};

export const PROJECT_ROOT = '/notebook';
export const PACKAGE_ROOT = '/python-packages';
export const PRIVATE_SOURCE_MODULE = '_cell';
export const REVEAL_MODULE = '_shared_types';
export const REVEAL_PATH = `${PROJECT_ROOT}/${REVEAL_MODULE}.py`;

/**
 * The code prefix of ty's own diagnostics on a Python cell's body. They show, but a notebook with them
 * still runs, since ty can be wrong about code that runs fine.
 */
export const PYTHON_TYPE_CODE_PREFIX = 'ty-';

const IDENTIFIER_PATTERN = /^[_\p{ID_Start}][_\p{ID_Continue}]*$/u;
const PYTHON_KEYWORDS: Readonly<Record<string, true>> = {
  False: true,
  None: true,
  True: true,
  and: true,
  as: true,
  assert: true,
  async: true,
  await: true,
  break: true,
  class: true,
  continue: true,
  def: true,
  del: true,
  elif: true,
  else: true,
  except: true,
  finally: true,
  for: true,
  from: true,
  global: true,
  if: true,
  import: true,
  in: true,
  is: true,
  lambda: true,
  nonlocal: true,
  not: true,
  or: true,
  pass: true,
  raise: true,
  return: true,
  try: true,
  while: true,
  with: true,
  yield: true
};

// Native hover and signature help can choose any overload's docstring.
const TABLE_DOC = `"""Shows a pandas or Polars data frame, or a list of dicts, as a table to search and sort.

    Without select, or with select=None, draws the table and returns None. With select='many', returns
    the selected rows as the same kind of frame or a list of the original dicts, initially empty.
    With select='one', returns a one-row frame or an original dict, or None before a pick.
    Selected rows follow table order, not click order.

    key names a stable column that tells rows apart, so a pick stays on its row when the data changes.
    Missing columns, missing identities and duplicate identities are refused. Without a key, a row
    is known by all of its values."""`;

const VIEW_STUB = `"""What a cell shows under its code."""
from typing import Literal, TypeVar, overload

_Row = TypeVar('_Row')
_Data = TypeVar('_Data')

@overload
def table(data: object, *, select: None = None, key: None = None) -> None:
    ${TABLE_DOC}
@overload
def table(data: list[_Row], *, select: Literal['many'], key: str | None = None) -> list[_Row]:
    ${TABLE_DOC}
@overload
def table(data: list[_Row], *, select: Literal['one'], key: str | None = None) -> _Row | None:
    ${TABLE_DOC}
@overload
def table(data: _Data, *, select: Literal['many'], key: str | None = None) -> _Data:
    ${TABLE_DOC}
@overload
def table(data: _Data, *, select: Literal['one'], key: str | None = None) -> _Data | None:
    ${TABLE_DOC}
def chart(figure: object, *, alt: str | None = None, zoom: bool = False) -> None:
    """Shows a Matplotlib figure, drawn in the page's theme, named for a screen reader by alt or its title.

    With zoom=True, the reader zooms and pans it, on rectilinear 2D axes."""
def svg(markup: str) -> None:
    """Shows an SVG document as this cell's face. data-ink on an element colors it from the theme."""
`;

/** `typerion.input`'s controls, as the runtime's take them. */
const INPUT_STUB = `"""Controls the notebook renders beside the cell. Each returns where its control stands."""
from typing import Literal, overload

class File:
    """A file the reader chose, which never leaves their browser.

    It is a path, so pd.read_csv(sales), open(sales) and Image.open(sales) read it as any file.
    """
    path: str
    name: str
    size: int
    type: str
    def __fspath__(self) -> str: ...
@overload
def file(*, accept: list[str] | None = None, multiple: Literal[False] = False,
         label: str | None = None) -> File | None:
    """The reader's file, or None until they choose one. accept names types, such as ['.csv', 'image/*']."""
@overload
def file(*, accept: list[str] | None = None, multiple: Literal[True], label: str | None = None) -> list[File]:
    """Every file the reader chose, none until they choose."""
`;

/** Cell sources stay private. `cell` stubs expose only the canonical shared names. */
export function computePythonProject(
  cells: readonly Cell[],
  packageSources: ReadonlyMap<string, string> = new Map()
): PythonProject {
  const modules = cells
    .filter(cell => cell.language === 'py')
    .map((cell, index) => ({
      cell,
      module: computeCellModule(cell.name),
      sourceModule: `_source_${index}`,
      sourcePath: `${PROJECT_ROOT}/${PRIVATE_SOURCE_MODULE}/_source_${index}.py`
    }));
  const counts = new Map<string, number>();
  for (const {module} of modules) {
    counts.set(module, (counts.get(module) ?? 0) + 1);
  }
  // Public imports cannot choose between aliases, but every source keeps its own private module.
  const publicModules = modules.filter(
    ({module}) => checkIsIdentifier(module) && module !== '__init__' && counts.get(module) === 1
  );
  const shared = modules.flatMap(({cell, sourceModule}, index) => {
    const alias = `_shared_${index}`;
    return [...new Set(listPythonExports(cell.source))]
      .filter(checkIsIdentifier)
      .map(name => ({cellName: cell.name, sourceModule, alias, name}));
  });
  const imports = [...new Map(shared.map(entry => [entry.sourceModule, entry.alias]))].map(
    ([module, alias]) => `import ${PRIVATE_SOURCE_MODULE}.${module} as ${alias}`
  );
  const header = ['from typing import reveal_type', ...imports];
  const reveals = shared.map(entry => `reveal_type(${entry.alias}.${entry.name})`);
  return {
    files: new Map([
      [`${PROJECT_ROOT}/${PRIVATE_SOURCE_MODULE}/__init__.py`, ''],
      [`${PROJECT_ROOT}/cell/__init__.pyi`, ''],
      [`${PROJECT_ROOT}/typerion/__init__.pyi`, ''],
      [`${PROJECT_ROOT}/typerion/view.pyi`, VIEW_STUB],
      [`${PROJECT_ROOT}/typerion/input.pyi`, INPUT_STUB],
      ...modules.map(({cell, sourcePath}) => [sourcePath, cell.source] as const),
      ...publicModules.map(({cell, module, sourceModule}) => {
        const names = [...new Set(listPythonExports(cell.source))].filter(checkIsIdentifier);
        const stub = [
          `__all__ = ${JSON.stringify(names)}`,
          ...names.map(name => `from ${PRIVATE_SOURCE_MODULE}.${sourceModule} import ${name} as ${name}`),
          ''
        ].join('\n');
        return [`${PROJECT_ROOT}/cell/${module}.pyi`, stub] as const;
      }),
      [REVEAL_PATH, [...header, ...reveals, ''].join('\n')],
      ...[...packageSources].map(([path, source]) => {
        if (
          path.includes('\\') ||
          path.includes('\0') ||
          path.split('/').some(part => part === '' || part === '.' || part === '..')
        ) {
          throw new Error(`Invalid installed Python source path: ${path}`);
        }
        return [`${PACKAGE_ROOT}/${path}`, source] as const;
      })
    ]),
    sourcePathByCell: new Map(modules.map(({cell, sourcePath}) => [cell.name, sourcePath])),
    cellNameByModule: new Map(publicModules.map(({cell, module}) => [module, cell.name])),
    untypedCellModules: new Set(
      cells
        .filter(cell => cell.language !== 'md')
        .map(cell => computeCellModule(cell.name))
        .filter(module => !publicModules.some(publicModule => publicModule.module === module))
    ),
    sharedNames: new Map(
      shared.map((entry, index) => [
        header.length + index + 1,
        {cellName: entry.cellName, name: entry.name, expression: `${entry.alias}.${entry.name}`}
      ])
    ),
    imports
  };
}

function computeCellModule(cellName: string): string {
  return cellName.replaceAll('-', '_').normalize('NFKC');
}

function checkIsIdentifier(name: string): boolean {
  return IDENTIFIER_PATTERN.test(name) && !Object.hasOwn(PYTHON_KEYWORDS, name);
}
