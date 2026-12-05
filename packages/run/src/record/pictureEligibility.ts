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
  readonly readInputs:
    | ((source: string, cells: PictureSource['cells']) => PictureResult<readonly string[] | undefined>)
    | undefined;
  readonly hasQueryLineage: true | undefined;
};

/*
 * Constants.
 */

const LIVE_DATA =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|pyfetch|open_url|requests|urllib|httpx|aiohttp|read_csv|read_json|read_excel|readRDS|readLines|download|url|socket)\b/i;
const DYNAMIC_CODE =
  /\b(?:eval|exec|compile|globals|locals|getattr|setattr|__import__|import_module|Function|globalThis|window|document|navigator|location|screen|localStorage|sessionStorage|Intl|process|require|source|system|Sys|do\.call|get|assign|class|yield)\b|\]\s*\(/;
const NONDETERMINISTIC =
  /\b(?:random|rand|randn|randint|default_rng|empty|sample|rnorm|runif|rbinom|rexp|rgamma|rpois|Sys\.time|Sys\.Date|proc\.time|performance|Date|datetime|time|today|now|uuid|secrets|crypto|play|file)\b/;
const PYTHON_PROCESS_STATE = /\b(?:hash|id)\b/;
/** Lua loaders also accept a string argument without parentheses. */
const LUA_DYNAMIC_CODE = /\b(?:load|loadfile|dofile|_G|_ENV|debug|os|io|package)\b/;
const PYTHON_MODULES =
  /^(?:matplotlib(?:\.pyplot|\.figure)?|numpy|pandas|math|statistics|io|IPython\.display|typerion\.(?:view|input)|cell\.[\w]+)$/;
const R_PACKAGES = /^(?:ggplot2|typerion)$/;
const TS_MODULES = /^(?:typerion:(?:view|input|signal)|cell:[\w-]+)$/;
const KNOWN_CALLS =
  /^(?:Figure|StringIO|array|arange|linspace|zeros|ones|full|sin|cos|tan|exp|log|log10|sqrt|abs|round|floor|ceil|sum|min|max|mean|median|len|range|list|tuple|dict|str|int|float|enumerate|zip|sorted|subplots|subplot|plot|bar|barh|scatter|hist|imshow|contour|contourf|pie|stem|step|fill_between|axhline|axvline|set_title|set_xlabel|set_ylabel|set_xlim|set_ylim|set_xticks|set_yticks|set_xticklabels|set_yticklabels|set|title|xlabel|ylabel|xlim|ylim|legend|grid|tight_layout|show|suptitle|chart|svg|slider|number|select|checkbox|c|seq|seq_len|seq_along|rep|data\\.frame|tibble|matrix|factor|as\\.factor|aes|ggplot|geom_point|geom_line|geom_col|geom_bar|geom_histogram|geom_tile|geom_raster|geom_boxplot|labs|ggtitle|theme|theme_minimal|theme_classic|library|print|par|lines|points|abline|image|rasterImage|array|map|filter|reduce|join|signal|view|append|mount|addEventListener|getContext|fillRect|clearRect|beginPath|moveTo|lineTo|stroke|fill|arc|fillText|setTransform|translate|scale|save|restore)$/;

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
    checkImports: undefined,
    readInputs: undefined,
    hasQueryLineage: undefined
  },
  data: {
    compute: computeStaticPictureEligibility,
    normalize: undefined,
    checkState: undefined,
    checkImports: undefined,
    readInputs: undefined,
    hasQueryLineage: undefined
  },
  ts: {
    compute: computeCodePictureEligibility,
    normalize: undefined,
    checkState: undefined,
    checkImports: checkHasTypeScriptImports,
    readInputs: readTypeScriptInputs,
    hasQueryLineage: undefined
  },
  py: {
    compute: computeCodePictureEligibility,
    normalize: source => source.normalize('NFKC'),
    checkState: source => !PYTHON_PROCESS_STATE.test(source) && !checkHasPythonSets(source),
    checkImports: checkHasPythonImports,
    readInputs: listPythonCellImports,
    hasQueryLineage: undefined
  },
  r: {
    compute: computeCodePictureEligibility,
    normalize: undefined,
    checkState: undefined,
    checkImports: checkHasRImports,
    readInputs: listRCellImports,
    hasQueryLineage: undefined
  },
  lua: {
    compute: computeCodePictureEligibility,
    normalize: blankLuaImports,
    checkState: source => !LUA_DYNAMIC_CODE.test(source),
    checkImports: checkHasLuaImports,
    readInputs: listLuaCellImports,
    hasQueryLineage: undefined
  },
  sql: {
    compute: computeSqlPictureEligibility,
    normalize: undefined,
    checkState: undefined,
    checkImports: undefined,
    readInputs: readSqlInputs,
    hasQueryLineage: true
  }
} satisfies Readonly<Record<CellLanguage, PictureLanguage>>;

/*
 * Helpers.
 */

/**
 * Unknown effects keep pending. A declarative cell checks only its SQL input lineage, leaving
 * non-SQL declarative figures to the independent drawing guard.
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
  for (const cell of source.cells) {
    const admission = await computeCellEligibility(cell, source.cells);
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

async function computeCodePictureEligibility(cell: PictureCell): Promise<PictureEligibility> {
  const normalized = (await readPictureLanguage(cell.language)?.normalize?.(cell.source)) ?? cell.source;
  const code = normalized.replace(/\bread_csv\s*\(\s*StringIO\s*\(/g, 'read_saved_csv(StringIO(');
  if (LIVE_DATA.test(code)) {
    return {isEligible: false, reason: 'live-data'};
  }
  if (!(await checkHasKnownExecution(cell, code))) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  return {isEligible: true};
}

async function checkHasKnownExecution(cell: PictureCell, code: string): Promise<boolean> {
  const language = readPictureLanguage(cell.language);
  return (
    !DYNAMIC_CODE.test(code) &&
    !NONDETERMINISTIC.test(code) &&
    language?.checkState?.(code) !== false &&
    (await language?.checkImports?.(cell.source)) === true &&
    checkHasKnownCalls(code)
  );
}

function checkHasKnownCalls(code: string): boolean {
  const functions = Array.from(code.matchAll(/\bdef\s+([A-Za-z_]\w*)\s*\(/g), match => match[1]);
  return Array.from(code.matchAll(/([A-Za-z_][\w.]*)\s*\(/g)).every(
    match =>
      match[1] === 'data.frame' ||
      match[1] === 'as.factor' ||
      /^(?:read_saved_csv|groupby|transform|fillna|pivot_table|unstack|display|toFixed)$/.test(
        match[1]!.split('.').at(-1)!
      ) ||
      functions.includes(match[1]!) ||
      KNOWN_CALLS.test(match[1]!.split('.').at(-1)!)
  );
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

function checkHasPythonImports(source: string): boolean {
  return Array.from(
    source.matchAll(/(?:^|[;\n])\s*(?:from\s+(\S+)\s+import\s+([^\n;]+)|import\s+([^\n;]+))/g)
  ).every(match => {
    const modules =
      match[1] === undefined ? match[3]!.split(',').map(value => value.trim().split(/\s+/)[0]!) : [match[1]];
    return modules.every(module => PYTHON_MODULES.test(module));
  });
}

function checkHasRImports(source: string): boolean {
  return Array.from(source.matchAll(/\b(?:library|require)\s*\(\s*['"]?([\w.]+)|\b([\w.]+)::/g)).every(
    match => R_PACKAGES.test((match[1] ?? match[2])!)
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
