import type {CellLanguage} from '@typerionlabs/format';
import {listPythonCellImports, listRCellImports} from '@typerionlabs/format/cell-imports';
import {blankLuaImports, listLuaCellImports, listLuaImports} from '@typerionlabs/format/lua-cells';
import {checkHasPythonSets} from '@typerionlabs/format/python-cells';
import {
  blankSqlStringsAndComments,
  computeSqlTableName,
  listSqlParameterMentions,
  listSqlTableMentions
} from '@typerionlabs/format/sql-cells';
import {listTypeScriptImports} from '@typerionlabs/format/typescript-cells';
import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';

/*
 * Types.
 */

type PictureSource = NonNullable<PageRecorder['pictureSource']>;
type PictureCell = PictureSource['cells'][number];
type PictureEligibility =
  | {readonly isEligible: true}
  | {readonly isEligible: false; readonly reason: 'live-data' | 'unverified-execution'};

type PictureResult<Value> = Value | Promise<Value>;
type PictureLanguage = {
  readonly compute: (cell: PictureCell, cells: PictureSource['cells']) => PictureResult<PictureEligibility>;
  readonly normalize: ((source: string) => PictureResult<string>) | undefined;
  readonly checkState: ((source: string) => boolean) | undefined;
  readonly checkImports: ((source: string) => PictureResult<boolean>) | undefined;
  /**
   * A function admits only the calls it knows from listed modules. `named` admits any call from a pinned
   * package, as its code is fixed, and still refuses the names of live data, clocks, randomness and
   * dynamic code.
   */
  readonly calls: 'named' | ((code: string, cells: PictureSource['cells']) => boolean);
  readonly readInputs:
    | ((source: string, cells: PictureSource['cells']) => PictureResult<readonly string[] | undefined>)
    | undefined;
  readonly hasQueryLineage: true | undefined;
  /** The functions a cell defines, which a figure in the same language may call once that cell passes. */
  readonly listFunctions: ((source: string) => readonly string[]) | undefined;
};

/*
 * Constants.
 */

const LIVE_DATA =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|pyfetch|open_url|requests|urllib|httpx|aiohttp|read_csv|read_json|read_excel|read\.(?:csv2?|delim2?|table|fwf)|fromJSON|curl\w*|readRDS|readLines|download|url|socket)\b/i;
const DYNAMIC_CODE =
  /\b(?:eval|exec|compile|globals|locals|getattr|setattr|__import__|import_module|Function|globalThis|window|document|navigator|location|screen|localStorage|sessionStorage|Intl|process|require|source|system|Sys|do\.call|get|assign|class|yield)\b|\]\s*\(/;
const NONDETERMINISTIC =
  /\b(?:random|rand|randn|randint|default_rng|empty|sample|rnorm|runif|rbinom|rexp|rgamma|rpois|rchisq|rbeta|rcauchy|rf|rgeom|rhyper|rlnorm|rlogis|rmultinom|rnbinom|rsignrank|rt|rweibull|rwilcox|Sys\.time|Sys\.Date|proc\.time|performance|Date|datetime|time|today|now|uuid|secrets|crypto|play|file)\b/;
const PYTHON_PROCESS_STATE = /\b(?:hash|id)\b/;
/**
 * Lua loaders also accept a string argument without parentheses. Beside dynamic code, Lua's hash order
 * changes between runs (`pairs`, `next`), an address shows in `tostring` of a table, the collector runs
 * when it likes (`collectgarbage`, `__gc`, `__mode`), and a string's metatable reaches every string
 * function (`getmetatable`).
 */
const LUA_DYNAMIC_CODE =
  /\b(?:load|loadfile|dofile|_G|_ENV|debug|os|io|package|pairs|next|tostring|collectgarbage|getmetatable|coroutine|__gc|__mode)\b/;
/**
 * The standard library functions whose result follows from their arguments alone. Left out: `math.random`
 * and `math.randomseed`, `string.format` (`%p` and a table's `%s` print an address), `string.dump`, and
 * `table.sort`, which picks a random pivot in a long array, so equal elements may land in either order.
 */
const LUA_PURE_LIBRARY: Readonly<Record<string, ReadonlySet<string>>> = {
  math: new Set([
    'abs',
    'acos',
    'asin',
    'atan',
    'ceil',
    'cos',
    'deg',
    'exp',
    'floor',
    'fmod',
    'huge',
    'log',
    'max',
    'maxinteger',
    'min',
    'mininteger',
    'modf',
    'pi',
    'rad',
    'sin',
    'sqrt',
    'tan',
    'tointeger',
    'type',
    'ult'
  ]),
  string: new Set([
    'byte',
    'char',
    'find',
    'gmatch',
    'gsub',
    'len',
    'lower',
    'match',
    'pack',
    'packsize',
    'rep',
    'reverse',
    'sub',
    'unpack',
    'upper'
  ]),
  table: new Set(['concat', 'insert', 'move', 'pack', 'remove', 'unpack']),
  utf8: new Set(['char', 'charpattern', 'codepoint', 'codes', 'len', 'offset'])
};
/** The base functions that are pure, and `typerion.value`'s constructors. */
const LUA_PURE_CALLS: ReadonlySet<string> = new Set([
  'assert',
  'error',
  'ipairs',
  'rawequal',
  'rawget',
  'rawlen',
  'rawset',
  'select',
  'setmetatable',
  'tonumber',
  'type',
  'bytes',
  'date',
  'rows'
]);
/** A read of a library table, with the member it names, if any. */
const LUA_LIBRARY_READ = /(?<![\w.:])(math|string|table|utf8)\b(?:\s*\.\s*([A-Za-z_]\w*))?/g;
/** A Lua comment or string, long or short, whose words are no code. */
const LUA_STRING_OR_COMMENT =
  /--\[(=*)\[[\s\S]*?\]\1\]|--[^\n]*|\[(=*)\[[\s\S]*?\]\2\]|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g;
/**
 * A call by any of Lua's forms, `f(…)`, `f{…}` and `f"…"`, including a method or field of an
 * expression, such as `(s):rep(2)`, which starts at its `:` or `.`.
 */
const LUA_CALL = /(?<![\w.:])((?:[.:]\s*)?[A-Za-z_]\w*(?:\s*[.:]\s*[A-Za-z_]\w*)*)\s*(?=[({"'])/g;
const LUA_KEYWORDS: ReadonlySet<string> = new Set([
  'and',
  'break',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'goto',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while'
]);
/** A function's definition in Lua: `function a.b:name(`, `local function name(` or `name = function(`. */
const LUA_FUNCTION_DEFINITION =
  /\bfunction\s+(?:[A-Za-z_]\w*\s*[.:]\s*)*([A-Za-z_]\w*)\s*\(|([A-Za-z_]\w*)\s*=\s*function\s*\(/g;
/** `local a, b = math.sqrt, string.rep`, an alias of library functions. */
const LUA_LOCAL_ASSIGNMENT = /\blocal\s+([A-Za-z_][\w\s,]*?)\s*=\s*([^\n;]+)/g;
const LUA_LIBRARY_FUNCTION = /^(math|string|table|utf8)\s*\.\s*([A-Za-z_]\w*)$/;
const TS_MODULES = /^(?:typerion:(?:view|input|signal)|cell:[\w-]+)$/;
const KNOWN_CALLS =
  /^(?:Figure|StringIO|array|arange|linspace|zeros|ones|full|sin|cos|tan|exp|log|log10|sqrt|abs|round|floor|ceil|sum|min|max|mean|median|len|range|list|tuple|dict|str|int|float|enumerate|zip|sorted|subplots|subplot|plot|bar|barh|scatter|hist|imshow|contour|contourf|pie|stem|step|fill_between|axhline|axvline|set_title|set_xlabel|set_ylabel|set_xlim|set_ylim|set_xticks|set_yticks|set_xticklabels|set_yticklabels|set|title|xlabel|ylabel|xlim|ylim|legend|grid|tight_layout|show|suptitle|chart|svg|slider|number|select|checkbox|c|seq|seq_len|seq_along|rep|data\\.frame|tibble|matrix|factor|as\\.factor|aes|ggplot|geom_point|geom_line|geom_col|geom_bar|geom_histogram|geom_tile|geom_raster|geom_boxplot|labs|ggtitle|theme|theme_minimal|theme_classic|library|print|par|lines|points|abline|image|rasterImage|array|map|filter|reduce|join|signal|view|append|mount|addEventListener|getContext|fillRect|clearRect|beginPath|moveTo|lineTo|stroke|fill|arc|fillText|setTransform|translate|scale|save|restore)$/;

/**
 * A canvas the cell makes and its 2D drawing and pixel calls. A drawing's only sources are what the cell
 * draws itself, since `Image`, `createImageBitmap` and `fetch` stay refused, so its pixels follow from
 * the cell's code.
 */
const TS_CANVAS_CALLS =
  /^(?:canvas|OffscreenCanvas|ImageData|Uint8ClampedArray|subarray|createImageData|getImageData|putImageData|drawImage|strokeRect|rect|closePath|quadraticCurveTo|bezierCurveTo|arcTo|ellipse|rotate|transform|resetTransform|createLinearGradient|createRadialGradient|addColorStop|strokeText|clip|setLineDash)$/;
/** Keywords a parenthesis follows, which read as calls otherwise. */
const TS_KEYWORDS = /^(?:if|for|while|switch|catch|return)$/;

const SQL_LIVE_DATA = /\b(?:read_\w+|httpfs|sqlite_scan|postgres_scan|delta_scan|iceberg_scan)\s*\(/i;
const SQL_UNVERIFIED =
  /\b(?:current_\w+|localtime|localtimestamp|session_user|user|sample|tablesample|pivot|unpivot|timestamp|timestamptz|date|time|interval)\b|["\u0080-\uFFFF]/i;
/** Only known pure scalar/aggregate calls and parenthesized query clauses are certified. */
const SQL_KNOWN_CALLS =
  /^(?:count|sum|avg|min|max|abs|round|floor|ceil|ceiling|coalesce|nullif|greatest|least|lower|upper|length|cast|in|filter|over|as|select|from|where|and|or|not|values)$/i;

const PICTURE_LANGUAGES = {
  md: {
    compute: computeStaticPictureEligibility,
    normalize: undefined,
    checkState: undefined,
    calls: checkHasKnownCalls,
    checkImports: undefined,
    readInputs: undefined,
    hasQueryLineage: undefined,
    listFunctions: undefined
  },
  data: {
    compute: computeStaticPictureEligibility,
    normalize: undefined,
    checkState: undefined,
    calls: checkHasKnownCalls,
    checkImports: undefined,
    readInputs: undefined,
    hasQueryLineage: undefined,
    listFunctions: undefined
  },
  ts: {
    compute: computeCodePictureEligibility,
    normalize: undefined,
    checkState: undefined,
    calls: checkHasKnownTypeScriptCalls,
    checkImports: checkHasTypeScriptImports,
    readInputs: readTypeScriptInputs,
    hasQueryLineage: undefined,
    listFunctions: undefined
  },
  py: {
    compute: computeCodePictureEligibility,
    normalize: source => source.normalize('NFKC'),
    checkState: source => !PYTHON_PROCESS_STATE.test(source) && !checkHasPythonSets(source),
    calls: 'named',
    checkImports: undefined,
    readInputs: listPythonCellImports,
    hasQueryLineage: undefined,
    listFunctions: undefined
  },
  r: {
    compute: computeCodePictureEligibility,
    normalize: undefined,
    checkState: undefined,
    calls: 'named',
    checkImports: undefined,
    readInputs: listRCellImports,
    hasQueryLineage: undefined,
    listFunctions: undefined
  },
  lua: {
    compute: computeCodePictureEligibility,
    normalize: blankLuaImports,
    checkState: source => !LUA_DYNAMIC_CODE.test(source),
    calls: checkHasKnownLuaCalls,
    checkImports: checkHasLuaImports,
    readInputs: listLuaCellImports,
    hasQueryLineage: undefined,
    listFunctions: source => listLuaFunctions(blankLuaText(source))
  },
  sql: {
    compute: computeSqlPictureEligibility,
    normalize: undefined,
    checkState: undefined,
    calls: checkHasKnownCalls,
    checkImports: undefined,
    readInputs: readSqlInputs,
    hasQueryLineage: true,
    listFunctions: undefined
  }
} satisfies Readonly<Record<CellLanguage, PictureLanguage>>;

/*
 * Helpers.
 */

/**
 * Unknown effects keep pending. A figure checks its own cell and the cells it imports, as an unrelated
 * cell can't change its drawing. A declarative cell checks only its SQL input lineage, leaving non-SQL
 * declarative figures to the independent drawing guard.
 */
export async function computePictureEligibility(
  source: PageRecorder['pictureSource'],
  target?: {readonly cellName: string; readonly drawingKind: string}
): Promise<
  | {readonly isEligible: true}
  | {readonly isEligible: false; readonly reason: 'live-data' | 'unverified-execution'}
> {
  if (source === undefined) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  if (target?.drawingKind === 'vega-lite') {
    return await computeDeclarativeEligibility(source, target.cellName);
  }
  if (source.hasImports) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  const cells = target === undefined ? source.cells : await listFigureInputs(source.cells, target.cellName);
  for (const cell of cells) {
    const admission = await computeCellEligibility(cell, cells);
    if (!admission.isEligible) {
      return admission;
    }
  }
  return {isEligible: true};
}

async function computeDeclarativeEligibility(
  source: PictureSource,
  target: string
): Promise<PictureEligibility> {
  if (!source.cells.some(cell => readPictureLanguage(cell.language)?.hasQueryLineage === true)) {
    return {isEligible: true};
  }
  const cells = await listFigureInputs(source.cells, target);
  if (!cells.some(cell => readPictureLanguage(cell.language)?.hasQueryLineage === true)) {
    return {isEligible: true};
  }
  return await computePictureEligibility({...source, cells});
}

async function computeCellEligibility(
  cell: PictureCell,
  cells: PictureSource['cells']
): Promise<PictureEligibility> {
  const language = readPictureLanguage(cell.language);
  return (language?.compute ?? computeCodePictureEligibility)(cell, cells);
}

function computeStaticPictureEligibility(): PictureEligibility {
  return {isEligible: true};
}

async function computeCodePictureEligibility(
  cell: PictureCell,
  cells: PictureSource['cells']
): Promise<PictureEligibility> {
  const normalized = (await readPictureLanguage(cell.language)?.normalize?.(cell.source)) ?? cell.source;
  const code = normalized.replace(/\bread_csv\s*\(\s*StringIO\s*\(/g, 'read_saved_csv(StringIO(');
  if (LIVE_DATA.test(code)) {
    return {isEligible: false, reason: 'live-data'};
  }
  if (!(await checkHasKnownExecution(cell, code, cells))) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  return {isEligible: true};
}

async function checkHasKnownExecution(
  cell: PictureCell,
  code: string,
  cells: PictureSource['cells']
): Promise<boolean> {
  const language = readPictureLanguage(cell.language);
  if (DYNAMIC_CODE.test(code) || NONDETERMINISTIC.test(code) || language?.checkState?.(code) === false) {
    return false;
  }
  if (language === undefined || language.calls === 'named') {
    return language !== undefined;
  }
  return (await language.checkImports?.(cell.source)) === true && language.calls(code, cells);
}

function checkHasKnownCalls(code: string): boolean {
  return checkEveryCall(code, () => false);
}

function checkHasKnownTypeScriptCalls(code: string): boolean {
  return checkEveryCall(
    code,
    callee => TS_KEYWORDS.test(callee) || TS_CANVAS_CALLS.test(callee.split('.').at(-1)!)
  );
}

function checkEveryCall(code: string, checkIsKnown: (callee: string) => boolean): boolean {
  const functions = Array.from(code.matchAll(/\bdef\s+([A-Za-z_]\w*)\s*\(/g), match => match[1]);
  return Array.from(code.matchAll(/([A-Za-z_][\w.]*)\s*\(/g)).every(
    match =>
      match[1] === 'data.frame' ||
      match[1] === 'as.factor' ||
      /^(?:read_saved_csv|groupby|transform|fillna|pivot_table|unstack|display|toFixed)$/.test(
        match[1]!.split('.').at(-1)!
      ) ||
      functions.includes(match[1]!) ||
      KNOWN_CALLS.test(match[1]!.split('.').at(-1)!) ||
      checkIsKnown(match[1]!)
  );
}

/**
 * Lua admits pure library functions, `typerion` modules' known calls, and the functions the figure's
 * own cells define, since each of those cells is checked in turn.
 */
function checkHasKnownLuaCalls(source: string, cells: PictureSource['cells']): boolean {
  const code = blankLuaText(source);
  if (!checkReadsPureLibrary(code)) {
    return false;
  }
  const defined = new Set(
    cells.flatMap(cell => readPictureLanguage(cell.language)?.listFunctions?.(cell.source) ?? [])
  );
  return Array.from(code.matchAll(LUA_CALL)).every(match => {
    const callee = match[1]!.replaceAll(/\s+/g, '');
    const name = callee.split(/[.:]/).at(-1)!;
    const library = LUA_LIBRARY_FUNCTION.exec(callee)?.[1];
    if (library !== undefined) {
      return LUA_PURE_LIBRARY[library]?.has(name) === true;
    }
    const isMethod = callee.includes(':');
    return (
      LUA_KEYWORDS.has(callee) ||
      defined.has(name) ||
      KNOWN_CALLS.test(name) ||
      (isMethod ? LUA_PURE_LIBRARY.string!.has(name) : LUA_PURE_CALLS.has(name))
    );
  });
}

/**
 * Every library table that code outside strings and comments reads is one of its pure functions, so
 * no other one can be reached, as by an alias or an index.
 */
function checkReadsPureLibrary(code: string): boolean {
  return Array.from(code.matchAll(LUA_LIBRARY_READ)).every(
    ([, library, member]) => member !== undefined && LUA_PURE_LIBRARY[library!]?.has(member) === true
  );
}

/** Lua code with each comment a space and each string empty, which keeps a call such as `f"…"` a call. */
function blankLuaText(source: string): string {
  return source.replace(LUA_STRING_OR_COMMENT, text => (text.startsWith('--') ? ' ' : '""'));
}

/** The functions Lua code defines, and its local aliases of pure library functions. */
function listLuaFunctions(code: string): readonly string[] {
  const definitions = Array.from(code.matchAll(LUA_FUNCTION_DEFINITION), match => match[1] ?? match[2]!);
  const aliases = Array.from(code.matchAll(LUA_LOCAL_ASSIGNMENT)).flatMap(match => {
    const names = match[1]!.split(',').map(name => name.trim());
    const values = match[2]!.split(',').map(value => value.trim());
    return names.filter((_, index) => {
      const [, library, member] = LUA_LIBRARY_FUNCTION.exec(values[index] ?? '') ?? [];
      return library !== undefined && LUA_PURE_LIBRARY[library]?.has(member!) === true;
    });
  });
  return [...definitions, ...aliases];
}

async function listFigureInputs(
  cells: PictureSource['cells'],
  target: string
): Promise<PictureSource['cells']> {
  const names = new Set([target]);
  for (const name of names) {
    const cell = cells.find(cell => cell.name === name);
    const inputs = cell === undefined ? undefined : await readCellInputs(cell, cells);
    if (inputs === undefined) {
      return cells;
    }
    for (const input of inputs) {
      names.add(input);
    }
  }
  return cells.filter(cell => cell.name !== undefined && names.has(cell.name));
}

async function readCellInputs(
  cell: PictureCell,
  cells: PictureSource['cells']
): Promise<readonly string[] | undefined> {
  const readInputs = readPictureLanguage(cell.language)?.readInputs;
  return readInputs === undefined ? [] : readInputs(cell.source, cells);
}

function readTypeScriptInputs(source: string): readonly string[] | undefined {
  return listTypeScriptImports(source)?.flatMap(({specifier, isTypeOnly}) =>
    !isTypeOnly && specifier.startsWith('cell:') ? [specifier.slice('cell:'.length)] : []
  );
}

function readSqlInputs(source: string, cells: PictureSource['cells']): readonly string[] | undefined {
  const sqlNames = [
    ...listSqlTableMentions(source).flatMap(({parts}) =>
      parts[0]?.text.toLowerCase() === 'cell' ? [parts[1]?.text ?? ''] : []
    ),
    ...listSqlParameterMentions(source).map(parameter => parameter.cellText)
  ];
  const names = sqlNames.map(
    sqlName =>
      cells.find(
        cell =>
          cell.name !== undefined && computeSqlTableName(cell.name).toLowerCase() === sqlName.toLowerCase()
      )?.name
  );
  if (names.some(name => name === undefined)) {
    return undefined;
  }
  return names.filter((name): name is string => name !== undefined);
}

function computeSqlPictureEligibility(
  current: PictureCell,
  cells: PictureSource['cells']
): PictureEligibility {
  const query = current.source;
  const code = blankSqlStringsAndComments(query).trim().replace(/;\s*$/, '');
  if (SQL_LIVE_DATA.test(code)) {
    return {isEligible: false, reason: 'live-data'};
  }
  const currentIndex = cells.indexOf(current);
  const names = new Set(
    cells.flatMap((cell, index) =>
      index < currentIndex && cell.name !== undefined ? [computeSqlTableName(cell.name).toLowerCase()] : []
    )
  );
  if (!checkIsKnownSqlQuery(code) || !checkHasSqlSources(query, code, names)) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  return {isEligible: true};
}

function checkIsKnownSqlQuery(code: string): boolean {
  return (
    /^select\b/i.test(code) &&
    !code.includes(';') &&
    !SQL_UNVERIFIED.test(code) &&
    Array.from(code.matchAll(/([\w.]+)\s*\(/g)).every(match => SQL_KNOWN_CALLS.test(match[1]!)) &&
    Array.from(code.matchAll(/\b(?:from|join)\b\s*(\S*)/gi)).every(match =>
      /^(?:cell\.|\()/i.test(match[1]!)
    ) &&
    !Array.from(
      code.matchAll(
        /\b(?:from|join)\b([\s\S]*?)(?=\b(?:where|group|order|having|limit|qualify|union|except|intersect|join)\b|$)/gi
      )
    ).some(match => match[1]!.includes(','))
  );
}

function checkHasSqlSources(query: string, code: string, names: ReadonlySet<string>): boolean {
  return (
    listSqlTableMentions(query).every(
      ({parts}) => parts[0]?.text.toLowerCase() === 'cell' && names.has(parts[1]?.text.toLowerCase() ?? '')
    ) &&
    listSqlParameterMentions(query).every(
      parameter => parameter.exportName !== undefined && names.has(parameter.cellText.toLowerCase())
    ) &&
    !code.replace(/\$cell\.[A-Za-z_]\w*\.[A-Za-z_]\w*/gi, '').includes('$')
  );
}

async function checkHasLuaImports(source: string): Promise<boolean> {
  return (await listLuaImports(source)).every(({module}) =>
    /^(?:typerion\.(?:view|input|value)|cell\.[a-z][a-z0-9-]*)$/.test(module)
  );
}

function checkHasTypeScriptImports(source: string): boolean {
  return Array.from(source.matchAll(/\b(?:from\s*|import\s*)['"]([^'"]+)['"]/g)).every(match =>
    TS_MODULES.test(match[1]!)
  );
}

function readPictureLanguage(language: string): PictureLanguage | undefined {
  return Object.hasOwn(PICTURE_LANGUAGES, language) ? PICTURE_LANGUAGES[language as CellLanguage] : undefined;
}
