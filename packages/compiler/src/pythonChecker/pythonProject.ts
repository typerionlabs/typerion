import type {Cell} from '@typerionlabs/format';
import {listPythonExports, readNativeNotebookSpecifier} from '@typerionlabs/format/cells';

import {listTypedDicts} from '#/pythonChecker/pythonTypedDicts.ts';
import type {
  PythonSharedName,
  PythonCheckRecovery,
  PythonTypedDict,
  PythonValueDefinition,
  TypeScriptStubs
} from '#/types/python.ts';

type PythonCellModule = {
  readonly cell: Cell;
  readonly module: string;
  readonly sourceModule: string;
  readonly sourcePath: string;
  readonly sharedNames: readonly string[];
  readonly imports: ReadonlyMap<string, {readonly module: string; readonly name: string}>;
  readonly codeNames: ReadonlySet<string>;
};

export type PythonProject = {
  readonly files: ReadonlyMap<string, string>;
  readonly sourcePathByCell: ReadonlyMap<string, string>;
  readonly cellNameByModule: ReadonlyMap<string, string>;
  /** The imported notebook each of its files belongs to, its stub and its private code, by path. */
  readonly notebookByPath: ReadonlyMap<string, string>;
  /**
   * The `cell` modules a cell runs with but no stub types: a cell in another language, or a Python
   * module two cells' names share.
   */
  readonly untypedCellModules: ReadonlySet<string>;
  /**
   * The names each TypeScript module's stub leaves out as code, by the path a cell imports the module
   * as. The check refuses a cell's import of one in its own words.
   */
  readonly codeNamesByModule: ReadonlyMap<string, ReadonlySet<string>>;
  readonly sharedNames: ReadonlyMap<number, PythonSharedName>;
  readonly typedDicts: readonly PythonTypedDict[];
  readonly imports: readonly string[];
  readonly recovery?: PythonCheckRecovery;
};

export const PROJECT_ROOT = '/notebook';
export const PACKAGE_ROOT = '/python-packages';
export const PRIVATE_SOURCE_MODULE = '_cell';

/** Where an imported notebook's Python code sits, private, so only its stub's names are public. */
const NOTEBOOK_SOURCE_MODULE = '_notebook';
/** Where each cell's public stub sits, as the `cell` package a cell imports another cell from. */
export const CELL_STUB_DIR = `${PROJECT_ROOT}/cell`;

/** How a cell imports another cell's module, `cell.<module>`. */
const CELL_MODULE_PREFIX = 'cell.';
export const REVEAL_MODULE = '_shared_types';
export const REVEAL_PATH = `${PROJECT_ROOT}/${REVEAL_MODULE}.py`;

const PYTHON_NAMED_IMPORT_PATTERN =
  /^[ \t]*from[ \t]+cell\.([A-Za-z_][A-Za-z0-9_]*)[ \t]+import[ \t]+(?:\(([^)]*)\)|([^\n#]+))/gm;
/** A top-level function, class or lambda, the code a cell defines rather than data. */
const PYTHON_CODE_PATTERN =
  /^(?:(?:async[ \t]+)?(?:def|class)[ \t]+([_\p{ID_Start}][_\p{ID_Continue}]*)|([_\p{ID_Start}][_\p{ID_Continue}]*)[ \t]*=[ \t]*lambda\b)/gmu;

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
import datetime as _dt
from typing import Any, Literal, TypeVar, overload

_Row = TypeVar('_Row')
_Data = TypeVar('_Data')

class _AxisPick:
    """What a reader picked from a chart along one axis or its legend, in the data's own units.

    Nothing picked means everything, so contains keeps every row until the reader narrows it."""
    @property
    def is_picked(self) -> bool:
        """True once the reader has picked. Until then the pick is everything."""
    @property
    def range(self) -> tuple[Any, Any] | None:
        """On a number or time axis, the pick's ends, low then high."""
    @property
    def categories(self) -> list[Any] | None:
        """On a category axis or a legend, the picked categories."""
    def contains(self, value: Any) -> Any:
        """Whether a value lies in the pick: one value gives a bool, a pandas or Polars column a column of them, and a Polars expression an expression."""

class _XYchartPick:
    """What a reader picked along both axes of a chart."""
    @property
    def is_picked(self) -> bool:
        """True once the reader has picked along either axis."""
    x: _AxisPick
    y: _AxisPick
    def contains(self, x: Any, y: Any) -> Any:
        """Whether a point lies in the pick along both axes."""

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
class PointPick:
    """The one mark a reader picked, by a click, a tap, or the keyboard.

    Nothing picked is no mark, so row and x are None until a reader picks one."""
    @property
    def is_picked(self) -> bool:
        """True once the reader has picked a mark."""
    @property
    def row(self) -> dict[str, object] | None:
        """The picked mark's row, as "Show data" lists it."""
    @property
    def x(self) -> object | None:
        """The picked mark's value along x."""
    def contains(self, value: object) -> object:
        """Whether a value is the picked mark's x: one value gives a bool, a pandas or Polars column a column of them."""

class PointsPick:
    """The marks a reader picked, each by a click, a tap or the keyboard, and on a Plotly figure by its lasso or box too. A second click lets a mark go."""
    @property
    def is_picked(self) -> bool:
        """True once the reader has picked a mark."""
    @property
    def rows(self) -> list[dict[str, object]]:
        """The marks picked, as rows, in the chart's order. Empty until the reader picks."""

@overload
def chart(figure: object, *, alt: str | None = None, zoom: bool = False, pick: None = None,
          label: None = None) -> None:
    """Shows a Matplotlib or Plotly figure, or an Altair chart, in the page's theme.

    alt names the chart for a screen reader. zoom=True retains rectilinear 2D Matplotlib axes.
    Altair uses .interactive() and Plotly uses its own zoom controls."""
@overload
def chart(figure: object, *, pick: Literal['x', 'y', 'color'], label: str | None = None,
          alt: str | None = None, zoom: bool = False) -> _AxisPick:
    """Binds native axes or named Matplotlib series. Histograms take whole bins."""
@overload
def chart(figure: object, *, pick: Literal['xy'], label: str | None = None,
          alt: str | None = None, zoom: bool = False) -> _XYchartPick:
    """Binds both native axes. Each native value changes when its cell runs again."""
@overload
def chart(figure: object, *, alt: str | None = None, zoom: bool = False,
          pick: Literal['point'], label: str | None = None) -> PointPick:
    """Shows a Matplotlib, Altair or Plotly chart and returns the one mark the reader picks."""
@overload
def chart(figure: object, *, alt: str | None = None, zoom: bool = False,
          pick: Literal['points'], label: str | None = None) -> PointsPick:
    """Shows an Altair or Plotly chart and returns the marks the reader picks. Matplotlib has no 'points'."""
def svg(markup: str) -> None:
    """Shows an SVG document as this cell's face. data-ink on an element colors it from the theme."""
`;

/** Pint's full facet hierarchy overflows WebKit's checker stack when constructing a registry. */
const PINT_STUB = `from typing import Any, Generic, Self, TypeVar, overload
from .delegates.formatter._format_helpers import formatter as formatter
from .errors import (
    DefinitionSyntaxError as DefinitionSyntaxError,
    DimensionalityError as DimensionalityError,
    LogarithmicUnitCalculusError as LogarithmicUnitCalculusError,
    OffsetUnitCalculusError as OffsetUnitCalculusError,
    PintError as PintError,
    RedefinitionError as RedefinitionError,
    UndefinedUnitError as UndefinedUnitError,
    UnitStrippedWarning as UnitStrippedWarning,
)
from .facets.context.objects import Context as Context
from .facets.group.objects import Group as Group
from .facets.measurement.objects import Measurement as Measurement
from .formatting import register_unit_format as register_unit_format
from .registry import ApplicationRegistry, LazyRegistry, Quantity as Quantity, Unit as Unit
from .util import logger as logger, pi_theorem as pi_theorem

__version__: str
application_registry: ApplicationRegistry

_Magnitude = TypeVar("_Magnitude", default=Any)

class _RegistryQuantity(Generic[_Magnitude]):
    magnitude: _Magnitude
    m: _Magnitude
    units: _RegistryUnit
    u: _RegistryUnit
    def to(self, other: str | _RegistryUnit, *contexts: Any, **kwargs: Any) -> Self: ...
    def to_base_units(self) -> Self: ...
    def to_reduced_units(self) -> Self: ...
    def __mul__(self, other: Any) -> Self: ...
    def __rmul__(self, other: Any) -> Self: ...
    def __truediv__(self, other: Any) -> Self: ...
    def __add__(self, other: Self) -> Self: ...
    def __sub__(self, other: Self) -> Self: ...

class _RegistryUnit:
    @overload
    def __rmul__(self, other: float) -> _RegistryQuantity[float]: ...
    @overload
    def __rmul__(self, other: _Magnitude) -> _RegistryQuantity[_Magnitude]: ...
    @overload
    def __mul__(self, other: _RegistryUnit) -> _RegistryUnit: ...
    @overload
    def __mul__(self, other: float) -> _RegistryQuantity[float]: ...
    @overload
    def __mul__(self, other: _Magnitude) -> _RegistryQuantity[_Magnitude]: ...
    def __truediv__(self, other: _RegistryUnit) -> _RegistryUnit: ...
    def __pow__(self, other: float) -> _RegistryUnit: ...

class UnitRegistry:
    Unit: type[_RegistryUnit]
    def __init__(self, *args: Any, **kwargs: Any) -> None: ...
    def __getattr__(self, name: str) -> _RegistryUnit: ...
    def __call__(self, expression: str, **kwargs: Any) -> _RegistryQuantity[Any]: ...
    def parse_units(self, name: str, **kwargs: Any) -> _RegistryUnit: ...
    def parse_expression(self, expression: str, **kwargs: Any) -> _RegistryQuantity[Any]: ...
    def define(self, definition: str) -> None: ...
    def Quantity(self, value: _Magnitude, units: str | _RegistryUnit | None = None) -> _RegistryQuantity[_Magnitude]: ...
def get_application_registry() -> ApplicationRegistry: ...
def set_application_registry(registry: Any) -> None: ...
`;

/**
 * The `pyodide` package as far as Typerion types it: `pyodide.http` alone, as Pyodide 314.0.7 writes it.
 * Every other member is `Any`, so code using the rest of Pyodide checks as it did with no stub.
 */
const PYODIDE_STUB = `from typing import Any

__version__: str

def __getattr__(name: str) -> Any: ...
`;

/**
 * Pyodide's own way to read the web, which no package brings types for: `pyfetch` through the browser's
 * fetch, `open_url` for a text file at once, and `pyxhr` for a request that waits.
 */
const PYODIDE_HTTP_STUB = `"""Reading the web through the browser, as Pyodide does."""
from io import StringIO
from typing import Any

from . import pyxhr as pyxhr

class HttpStatusError(OSError):
    status: int
    status_text: str
    url: str
    def __init__(self, status: int, status_text: str, url: str) -> None: ...

class BodyUsedError(OSError):
    def __init__(self, *args: Any) -> None: ...

class AbortError(OSError):
    def __init__(self, reason: Any) -> None: ...

class FetchResponse:
    js_request: Any
    js_response: Any
    abort_controller: Any
    abort_signal: Any
    def __init__(
        self, request: Any, js_response: Any, abort_controller: Any = None, abort_signal: Any = None
    ) -> None: ...
    @property
    def body_used(self) -> bool: ...
    @property
    def headers(self) -> dict[str, str]: ...
    @property
    def ok(self) -> bool: ...
    @property
    def redirected(self) -> bool: ...
    @property
    def status(self) -> int: ...
    @property
    def status_text(self) -> str: ...
    @property
    def type(self) -> str: ...
    @property
    def url(self) -> str: ...
    def raise_for_status(self) -> None: ...
    def clone(self) -> FetchResponse: ...
    async def buffer(self) -> Any: ...
    async def text(self) -> str: ...
    async def string(self) -> str: ...
    async def json(self, **kwargs: Any) -> Any: ...
    async def memoryview(self) -> memoryview: ...
    async def bytes(self) -> bytes: ...
    async def unpack_archive(self, *, extract_dir: str | None = None, format: str | None = None) -> None: ...
    def abort(self, reason: Any = None) -> None: ...

async def pyfetch(
    request: Any, /, *, signal: Any = None, fetcher: Any = None, **kwargs: Any
) -> FetchResponse: ...
def open_url(url: str) -> StringIO: ...
`;

/** `pyodide.http.pyxhr`: requests that wait for their answer, through the browser's XMLHttpRequest. */
const PYODIDE_PYXHR_STUB = `from typing import Any, NotRequired, TypedDict, Unpack

class XHRError(OSError): ...

class XHRNetworkError(XHRError):
    def __init__(self, message: str = ...) -> None: ...

class XHRRequestParams(TypedDict):
    headers: NotRequired[dict[str, str]]
    params: NotRequired[dict[str, Any]]
    data: NotRequired[str | bytes]
    json: NotRequired[dict[str, Any] | list[Any]]
    auth: NotRequired[tuple[str, str] | list[str]]

class XHRResponse:
    def __init__(self, xhr: Any) -> None: ...
    @property
    def status_code(self) -> int: ...
    @property
    def content(self) -> bytes: ...
    @property
    def text(self) -> str: ...
    @property
    def headers(self) -> dict[str, str]: ...
    @property
    def ok(self) -> bool: ...
    @property
    def url(self) -> str: ...
    def json(self, **kwargs: Any) -> Any: ...
    def raise_for_status(self) -> None: ...

def get(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
def post(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
def put(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
def delete(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
def head(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
def patch(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
def options(url: str, **kwargs: Unpack[XHRRequestParams]) -> XHRResponse: ...
`;

/** `typerion.input`'s controls, as the runtime's take them. */
const INPUT_STUB = `"""Controls the notebook renders beside the cell. Each returns where its control stands.

Import it as ui, with import typerion.input as ui, so ui.date never meets datetime.date.
"""
import datetime as _dt
from collections.abc import Sequence
from typing import Literal, overload

_Day = _dt.date | str
_Option = str | dict[str, str]

@overload
def slider(*, min: float, max: float, value: int, step: int | None = None, unit: str | None = None,
           label: str | None = None, scale: Literal['linear', 'log'] | None = None,
           reverse: bool | None = None) -> int:
    """A number the reader sets with a slider beside this cell. The cell runs again as it moves."""
@overload
def slider(*, min: float, max: float, value: float, step: float | None = None, unit: str | None = None,
           label: str | None = None, scale: Literal['linear', 'log'] | None = None,
           reverse: bool | None = None) -> float:
    """A number the reader sets with a slider beside this cell. The cell runs again as it moves."""
@overload
def slider(*, min: float, max: float, value: tuple[float, float], step: float | None = None,
           unit: str | None = None, label: str | None = None, scale: Literal['linear', 'log'] | None = None,
           reverse: bool | None = None) -> tuple[float, float]:
    """A pair, low then high, the reader sets with a slider of two thumbs."""
def number(*, value: float, min: float | None = None, max: float | None = None, step: float | None = None,
           unit: str | None = None, label: str | None = None) -> float:
    """A number the reader types."""
def text(*, value: str, lines: int | None = None, placeholder: str | None = None, label: str | None = None) -> str:
    """Text the reader types, on one line or several."""
@overload
def date(*, value: _Day, min: _Day | None = None, max: _Day | None = None, label: str | None = None) -> _dt.date:
    """A day the reader picks."""
@overload
def date(*, value: tuple[_Day, _Day], min: _Day | None = None, max: _Day | None = None,
         label: str | None = None) -> tuple[_dt.date, _dt.date]:
    """A range of days, start then end."""
def datetime(*, value: _dt.datetime | str, tz: str | None = None,
             label: str | None = None) -> _dt.datetime:
    """A time on the clock, to the minute, read in tz or the reader's own zone, as an aware datetime."""
def color(*, value: str, label: str | None = None) -> str:
    """A color as lowercase hex, such as '#4682b4'."""
def choice(*, options: Sequence[_Option], value: str, label: str | None = None) -> str:
    """One of options."""
def multiselect(*, options: Sequence[_Option], value: Sequence[str], label: str | None = None) -> list[str]:
    """Any of options."""
def toggle(*, value: bool, label: str | None = None) -> bool:
    """On or off."""
def button(*, label: str) -> int:
    """How many times the reader has pressed it, from 0. Each press runs the cell again."""
def play(*, duration: float | None = None, loop: bool | None = None, autoplay: bool | None = None,
         label: str | None = None) -> float:
    """Seconds on a clock the reader plays. The cell runs again as it plays."""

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

/**
 * Cell sources stay private. `cell` stubs expose only the canonical shared names. `notebookSources` is
 * the Python exports cell of each imported notebook, by the path a cell imports it as, such as
 * `typerion.handle.milo.forecasts`, whose stub there shares what its `__all__` lists.
 * `typeScriptStubs` types a TypeScript cell, or a notebook whose exports cell is TypeScript, the same
 * way, at the path a cell imports it as.
 */
export function computePythonProject(
  cells: readonly Cell[],
  packageSources: ReadonlyMap<string, string> = new Map(),
  notebookSources: ReadonlyMap<string, string> = new Map(),
  typeScriptStubs: TypeScriptStubs = new Map()
): PythonProject {
  const modules = computePythonCellModules(cells);
  const publicModules = listPublicPythonModules(modules);
  const definitions = readPythonValueDefinitions(modules, publicModules);
  const sourcePathByCell = new Map(modules.map(({cell, sourcePath}) => [cell.name, sourcePath]));
  const shared = modules.flatMap(({cell, sourceModule, sharedNames}, index) => {
    const alias = computeSharedAlias(index);
    return sharedNames.map(name => {
      const definition = definitions.get(cell.name)?.get(name);
      return {
        cellName: cell.name,
        sourceModule,
        alias,
        name,
        typeSourcePath: definition === undefined ? undefined : sourcePathByCell.get(definition.cellName)
      };
    });
  });
  const imports = [...new Map(shared.map(entry => [entry.sourceModule, entry.alias]))].map(
    ([module, alias]) => `import ${PRIVATE_SOURCE_MODULE}.${module} as ${alias}`
  );
  const header = ['from typing import cast, reveal_type', ...imports];
  const reveals = shared.map(entry => `reveal_type(${entry.alias}.${entry.name})`);
  const typedDictProbes = computeTypedDictProbes(modules, header.length + reveals.length + 1);
  const stubFiles = computeTypeScriptStubFiles(
    typeScriptStubs,
    new Set(publicModules.map(({module}) => module))
  );
  return {
    files: new Map([
      [`${PROJECT_ROOT}/${PRIVATE_SOURCE_MODULE}/__init__.py`, ''],
      [`${CELL_STUB_DIR}/__init__.pyi`, ''],
      [`${PROJECT_ROOT}/typerion/__init__.pyi`, ''],
      [`${PROJECT_ROOT}/typerion/view.pyi`, VIEW_STUB],
      [`${PROJECT_ROOT}/typerion/input.pyi`, INPUT_STUB],
      [`${PROJECT_ROOT}/pyodide/__init__.pyi`, PYODIDE_STUB],
      [`${PROJECT_ROOT}/pyodide/http/__init__.pyi`, PYODIDE_HTTP_STUB],
      [`${PROJECT_ROOT}/pyodide/http/pyxhr.pyi`, PYODIDE_PYXHR_STUB],
      ...modules.map(({cell, sourcePath}) => [sourcePath, cell.source] as const),
      ...publicModules.map(({module, sourceModule, sharedNames: names}) => {
        const stub = [
          `__all__ = ${JSON.stringify(names)}`,
          ...names.map(name => `from ${PRIVATE_SOURCE_MODULE}.${sourceModule} import ${name} as ${name}`),
          ''
        ].join('\n');
        return [`${CELL_STUB_DIR}/${module}.pyi`, stub] as const;
      }),
      ...computeNotebookFiles(notebookSources),
      ...stubFiles.files,
      [REVEAL_PATH, [...header, ...reveals, ...typedDictProbes.lines, ''].join('\n')],
      ...[...packageSources].map(([path, source]) => {
        if (
          path.includes('\\') ||
          path.includes('\0') ||
          path.split('/').some(part => part === '' || part === '.' || part === '..')
        ) {
          throw new Error(`Invalid installed Python source path: ${path}`);
        }
        return [`${PACKAGE_ROOT}/${path}`, source] as const;
      }),
      ...computePintStub(packageSources)
    ]),
    sourcePathByCell,
    cellNameByModule: new Map(publicModules.map(({cell, module}) => [module, cell.name])),
    notebookByPath: computeNotebookByPath(notebookSources, typeScriptStubs),
    untypedCellModules: new Set(
      cells
        .filter(cell => cell.language !== 'md')
        .map(cell => computeCellModule(cell.name))
        .filter(module => !publicModules.some(publicModule => publicModule.module === module))
        .filter(module => !stubFiles.cellModules.has(module))
    ),
    codeNamesByModule: new Map([...typeScriptStubs].map(([path, {code}]) => [path, new Set(code)])),
    sharedNames: new Map(
      shared.map((entry, index) => [
        header.length + index + 1,
        {
          cellName: entry.cellName,
          name: entry.name,
          expression: `${entry.alias}.${entry.name}`,
          typeSourcePath: entry.typeSourcePath
        }
      ])
    ),
    typedDicts: typedDictProbes.typedDicts,
    imports
  };
}

function computePintStub(
  packageSources: ReadonlyMap<string, string>
): readonly (readonly [string, string])[] {
  if (!packageSources.has('pint/__init__.py') || packageSources.has('pint/__init__.pyi')) {
    return [];
  }
  return [[`${PACKAGE_ROOT}/pint/__init__.pyi`, PINT_STUB]];
}

/** Follows named value imports within the same unambiguous namespace the native checker reads. */
export function computePythonValueDefinitions(
  cells: readonly Cell[]
): ReadonlyMap<string, ReadonlyMap<string, PythonValueDefinition>> {
  const modules = computePythonCellModules(cells);
  return readPythonValueDefinitions(modules, listPublicPythonModules(modules));
}

function computePythonCellModules(cells: readonly Cell[]): readonly PythonCellModule[] {
  return cells
    .filter(cell => cell.language === 'py')
    .map((cell, index) => ({
      cell,
      module: computeCellModule(cell.name),
      sourceModule: `_source_${index}`,
      sourcePath: `${PROJECT_ROOT}/${PRIVATE_SOURCE_MODULE}/_source_${index}.py`,
      sharedNames: [...new Set(listPythonExports(cell.source))].filter(checkIsIdentifier),
      imports: readPythonValueImports(cell.source),
      codeNames: new Set(
        [...cell.source.matchAll(PYTHON_CODE_PATTERN)].flatMap(([, defined, assigned]) => {
          const name = defined ?? assigned;
          return name === undefined ? [] : [name.normalize('NFKC')];
        })
      )
    }));
}

function listPublicPythonModules(modules: readonly PythonCellModule[]): readonly PythonCellModule[] {
  const counts = new Map<string, number>();
  for (const {module} of modules) {
    counts.set(module, (counts.get(module) ?? 0) + 1);
  }
  return modules.filter(
    ({module}) => checkIsIdentifier(module) && module !== '__init__' && counts.get(module) === 1
  );
}

function readPythonValueImports(
  source: string
): ReadonlyMap<string, {readonly module: string; readonly name: string}> {
  const imports = new Map<string, {readonly module: string; readonly name: string}>();
  for (const [, module, parenthesized, line] of source.matchAll(PYTHON_NAMED_IMPORT_PATTERN)) {
    if (module === undefined) {
      continue;
    }
    for (const entry of (parenthesized ?? line ?? '').split(',')) {
      const [name, alias] = entry.trim().split(/\s+as\s+/);
      if (name !== undefined && checkIsIdentifier(name)) {
        imports.set((alias ?? name).normalize('NFKC'), {module, name: name.normalize('NFKC')});
      }
    }
  }
  return imports;
}

function readPythonValueDefinitions(
  modules: readonly PythonCellModule[],
  publicModules: readonly PythonCellModule[]
): ReadonlyMap<string, ReadonlyMap<string, PythonValueDefinition>> {
  const byModule = new Map(publicModules.map(module => [module.module, module]));
  const definitions = new Map<string, Map<string, PythonValueDefinition>>();
  for (const module of modules) {
    const names = new Map<string, PythonValueDefinition>();
    for (const name of module.sharedNames) {
      const definition = findPythonValueDefinition(byModule, module, name);
      if (definition !== undefined) {
        names.set(name, definition);
      }
    }
    definitions.set(module.cell.name, names);
  }
  return definitions;
}

function findPythonValueDefinition(
  modules: ReadonlyMap<string, PythonCellModule>,
  start: PythonCellModule,
  name: string
): PythonValueDefinition | undefined {
  let current = start;
  let currentName = name;
  for (let depth = 0; depth <= modules.size; depth += 1) {
    const imported = current.imports.get(currentName);
    if (imported === undefined) {
      return {
        cellName: current.cell.name,
        name: currentName,
        isCode: current.codeNames.has(currentName)
      };
    }
    const next = modules.get(imported.module);
    if (next === undefined || !next.sharedNames.includes(imported.name)) {
      return undefined;
    }
    current = next;
    currentName = imported.name;
  }
  return undefined;
}

/**
 * Reveal lines for the fields of each `TypedDict` of a cell that shares names, from `firstLine` on: a
 * value of the class, then one reveal per field, so each field's revealed type maps back by its line.
 * An unshared class is probed too, since a shared value's type may use it.
 */
function computeTypedDictProbes(
  modules: readonly PythonCellModule[],
  firstLine: number
): {readonly lines: readonly string[]; readonly typedDicts: readonly PythonTypedDict[]} {
  const lines: string[] = [];
  const typedDicts: PythonTypedDict[] = [];
  for (const [index, {cell, sourcePath, sharedNames: names}] of modules.entries()) {
    const sharedNames = new Set(names);
    if (sharedNames.size === 0) {
      continue;
    }
    for (const declared of listTypedDicts(cell.source)) {
      const value = `_typed_dict_${typedDicts.length}`;
      // The first field's reveal sits on the line after the value's.
      const firstFieldLine = firstLine + lines.length + 1;
      lines.push(
        `${value} = cast(${computeSharedAlias(index)}.${declared.name}, None)`,
        ...declared.fields.map(field => `reveal_type(${value}[${JSON.stringify(field)}])`)
      );
      const fields = declared.fields.map((field, offset) => ({name: field, line: firstFieldLine + offset}));
      typedDicts.push({name: declared.name, sourcePath, isShared: sharedNames.has(declared.name), fields});
    }
  }
  return {lines, typedDicts};
}

/**
 * Each imported notebook's code, private, and its stub at its path, inside the packages that hold it.
 * @throws For a path that names no notebook, which only a compiler fault passes.
 */
function computeNotebookFiles(
  notebookSources: ReadonlyMap<string, string>
): readonly (readonly [string, string])[] {
  const entries = [...notebookSources];
  const files = entries.flatMap(([path, source], index): readonly (readonly [string, string])[] => {
    const sourceModule = computeNotebookSourceModule(index);
    const names = [...new Set(listPythonExports(source))].filter(checkIsIdentifier);
    const stub = [
      `__all__ = ${JSON.stringify(names)}`,
      ...names.map(name => `from ${NOTEBOOK_SOURCE_MODULE}.${sourceModule} import ${name} as ${name}`),
      ''
    ].join('\n');
    return [...computeNotebookPackageFiles(path, stub), [computeNotebookSourcePath(index), source]];
  });
  return entries.length === 0
    ? []
    : [[`${PROJECT_ROOT}/${NOTEBOOK_SOURCE_MODULE}/__init__.py`, ''], ...files];
}

/**
 * Each TypeScript module's stub at the path a cell imports it as: a cell's in `cell`, unless a Python
 * cell's public module has its name, and a notebook's inside the packages that hold it. `cellModules`
 * are the cells' modules the stubs type.
 */
function computeTypeScriptStubFiles(
  typeScriptStubs: TypeScriptStubs,
  pythonModules: ReadonlySet<string>
): {readonly files: readonly (readonly [string, string])[]; readonly cellModules: ReadonlySet<string>} {
  const files: (readonly [string, string])[] = [];
  const cellModules = new Set<string>();
  for (const [path, {stub}] of typeScriptStubs) {
    if (!path.startsWith(CELL_MODULE_PREFIX)) {
      files.push(...computeNotebookPackageFiles(path, stub));
      continue;
    }
    const module = path.slice(CELL_MODULE_PREFIX.length);
    if (!pythonModules.has(module)) {
      files.push([`${CELL_STUB_DIR}/${module}.pyi`, stub]);
      cellModules.add(module);
    }
  }
  return {files, cellModules};
}

/**
 * A notebook's stub at the path a cell imports it as, such as `typerion.handle.milo.forecasts`, inside
 * the packages that hold it.
 * @throws For a path that names no notebook, which only a compiler fault passes.
 */
function computeNotebookPackageFiles(path: string, stub: string): readonly (readonly [string, string])[] {
  if (readNativeNotebookSpecifier(path) === undefined) {
    throw new Error(`${path} isn't a notebook's Python path.`);
  }
  const parts = path.split('.');
  const packages = parts
    .slice(2, -1)
    .map(
      (_part, depth) => [`${PROJECT_ROOT}/${parts.slice(0, depth + 3).join('/')}/__init__.pyi`, ''] as const
    );
  return [
    [`${PROJECT_ROOT}/${parts.slice(0, 2).join('/')}/__init__.pyi`, ''],
    ...packages,
    [computeNotebookStubPath(path), stub]
  ];
}

/** Each imported notebook's files, its stub and any private Python code, with the notebook they belong to. */
function computeNotebookByPath(
  notebookSources: ReadonlyMap<string, string>,
  typeScriptStubs: TypeScriptStubs
): ReadonlyMap<string, string> {
  const pythonFiles = [...notebookSources.keys()].flatMap((path, index) => {
    const specifier = readNativeNotebookSpecifier(path);
    if (specifier === undefined) {
      return [];
    }
    return [
      [computeNotebookStubPath(path), specifier],
      [computeNotebookSourcePath(index), specifier]
    ] as const;
  });
  const typeScriptFiles = [...typeScriptStubs.keys()].flatMap(path => {
    const specifier = readNativeNotebookSpecifier(path);
    return specifier === undefined ? [] : [[computeNotebookStubPath(path), specifier] as const];
  });
  return new Map([...pythonFiles, ...typeScriptFiles]);
}

function computeNotebookStubPath(path: string): string {
  return `${PROJECT_ROOT}/${path.split('.').join('/')}.pyi`;
}

function computeNotebookSourceModule(index: number): string {
  return `_source_${index}`;
}

function computeNotebookSourcePath(index: number): string {
  return `${PROJECT_ROOT}/${NOTEBOOK_SOURCE_MODULE}/${computeNotebookSourceModule(index)}.py`;
}

/** The module a Python cell imports another cell as, under `cell`. */
export function computeCellModule(cellName: string): string {
  return cellName.replaceAll('-', '_').normalize('NFKC');
}

/** Whether `name` is a word Python reserves, which no Python name can be. */
export function checkIsPythonKeyword(name: string): boolean {
  return Object.hasOwn(PYTHON_KEYWORDS, name);
}

function checkIsIdentifier(name: string): boolean {
  return IDENTIFIER_PATTERN.test(name) && !Object.hasOwn(PYTHON_KEYWORDS, name);
}

/** The name the reveal module imports the `index`th Python cell's private source as. */
function computeSharedAlias(index: number): string {
  return `_shared_${index}`;
}
