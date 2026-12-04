import {listPythonCellImports, listRCellImports} from '@typerionlabs/format/cell-imports';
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

/*
 * Helpers.
 */

/**
 * Unknown effects keep pending. A declarative cell checks only its SQL input lineage, leaving
 * non-SQL declarative figures to the independent drawing guard.
 */
export function computePictureEligibility(
  source: PageRecorder['pictureSource'],
  target?: {readonly cellName: string; readonly drawingKind: string}
):
  | {readonly isEligible: true}
  | {readonly isEligible: false; readonly reason: 'live-data' | 'unverified-execution'} {
  if (source === undefined) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  if (target?.drawingKind === 'vega-lite') {
    return computeDeclarativeEligibility(source, target.cellName);
  }
  if (source.hasImports) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  for (const cell of source.cells) {
    const admission = computeCellEligibility(cell, source.cells);
    if (!admission.isEligible) {
      return admission;
    }
  }
  return {isEligible: true};
}

function computeDeclarativeEligibility(source: PictureSource, target: string): PictureEligibility {
  if (!source.cells.some(cell => cell.language === 'sql')) {
    return {isEligible: true};
  }
  const cells = listFigureInputs(source.cells, target);
  if (!cells.some(cell => cell.language === 'sql')) {
    return {isEligible: true};
  }
  return computePictureEligibility({...source, cells});
}

function computeCellEligibility(cell: PictureCell, cells: PictureSource['cells']): PictureEligibility {
  if (cell.language === 'md' || cell.language === 'data') {
    return {isEligible: true};
  }
  if (cell.language === 'sql') {
    return computeSqlPictureEligibility(cell.source, cells, cell);
  }
  const normalized = cell.language === 'py' ? cell.source.normalize('NFKC') : cell.source;
  const code = normalized.replace(/\bread_csv\s*\(\s*StringIO\s*\(/g, 'read_saved_csv(StringIO(');
  if (LIVE_DATA.test(code)) {
    return {isEligible: false, reason: 'live-data'};
  }
  if (!checkHasKnownExecution(cell, code)) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  return {isEligible: true};
}

function checkHasKnownExecution(cell: PictureCell, code: string): boolean {
  return (
    !DYNAMIC_CODE.test(code) &&
    !NONDETERMINISTIC.test(code) &&
    !(cell.language === 'py' && (PYTHON_PROCESS_STATE.test(code) || checkHasPythonSets(code))) &&
    checkHasKnownImports(cell) &&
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

function listFigureInputs(cells: PictureSource['cells'], target: string): PictureSource['cells'] {
  const names = new Set([target]);
  for (const name of names) {
    const cell = cells.find(cell => cell.name === name);
    const inputs = cell === undefined ? undefined : readCellInputs(cell, cells);
    if (inputs === undefined) {
      return cells;
    }
    for (const input of inputs) {
      names.add(input);
    }
  }
  return cells.filter(cell => cell.name !== undefined && names.has(cell.name));
}

function readCellInputs(cell: PictureCell, cells: PictureSource['cells']): readonly string[] | undefined {
  if (cell.language === 'ts') {
    return listTypeScriptImports(cell.source)?.flatMap(({specifier, isTypeOnly}) =>
      !isTypeOnly && specifier.startsWith('cell:') ? [specifier.slice('cell:'.length)] : []
    );
  }
  if (cell.language === 'py') {
    return listPythonCellImports(cell.source);
  }
  if (cell.language === 'r') {
    return listRCellImports(cell.source);
  }
  if (cell.language !== 'sql') {
    return [];
  }
  const sqlNames = [
    ...listSqlTableMentions(cell.source).flatMap(({parts}) =>
      parts[0]?.text.toLowerCase() === 'cell' ? [parts[1]?.text ?? ''] : []
    ),
    ...listSqlParameterMentions(cell.source).map(parameter => parameter.cellText)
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
  query: string,
  cells: PictureSource['cells'],
  current: PictureCell
): PictureEligibility {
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

function checkHasKnownImports(cell: {readonly language: string; readonly source: string}): boolean {
  if (cell.language === 'py') {
    return Array.from(
      cell.source.matchAll(/(?:^|[;\n])\s*(?:from\s+(\S+)\s+import\s+([^\n;]+)|import\s+([^\n;]+))/g)
    ).every(match => {
      const modules =
        match[1] === undefined
          ? match[3]!.split(',').map(value => value.trim().split(/\s+/)[0]!)
          : [match[1]];
      return modules.every(module => PYTHON_MODULES.test(module));
    });
  }
  if (cell.language === 'r') {
    return Array.from(cell.source.matchAll(/\b(?:library|require)\s*\(\s*['"]?([\w.]+)|\b([\w.]+)::/g)).every(
      match => R_PACKAGES.test((match[1] ?? match[2])!)
    );
  }
  if (cell.language === 'ts') {
    return Array.from(cell.source.matchAll(/\b(?:from\s*|import\s*)['"]([^'"]+)['"]/g)).every(match =>
      TS_MODULES.test(match[1]!)
    );
  }
  return false;
}
