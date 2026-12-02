import {checkHasPythonSets} from '@typerionlabs/format/python-cells';
import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';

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

/*
 * Helpers.
 */

/** Unknown effects keep their final-size pending state rather than borrowing a saved answer. */
export function computePictureEligibility(
  source: PageRecorder['pictureSource']
):
  | {readonly isEligible: true}
  | {readonly isEligible: false; readonly reason: 'live-data' | 'unverified-execution'} {
  if (source === undefined || source.hasImports) {
    return {isEligible: false, reason: 'unverified-execution'};
  }
  for (const cell of source.cells) {
    if (cell.language === 'md' || cell.language === 'data') {
      continue;
    }
    const normalized = cell.language === 'py' ? cell.source.normalize('NFKC') : cell.source;
    const code = normalized.replace(/\bread_csv\s*\(\s*StringIO\s*\(/g, 'read_saved_csv(StringIO(');
    const functions = Array.from(code.matchAll(/\bdef\s+([A-Za-z_]\w*)\s*\(/g), match => match[1]);
    if (LIVE_DATA.test(code)) {
      return {isEligible: false, reason: 'live-data'};
    }
    if (
      DYNAMIC_CODE.test(code) ||
      NONDETERMINISTIC.test(code) ||
      (cell.language === 'py' && (PYTHON_PROCESS_STATE.test(code) || checkHasPythonSets(code))) ||
      !checkHasKnownImports(cell) ||
      !Array.from(code.matchAll(/([A-Za-z_][\w.]*)\s*\(/g)).every(
        match =>
          match[1] === 'data.frame' ||
          match[1] === 'as.factor' ||
          /^(?:read_saved_csv|groupby|transform|fillna|pivot_table|unstack|display)$/.test(
            match[1]!.split('.').at(-1)!
          ) ||
          functions.includes(match[1]!) ||
          KNOWN_CALLS.test(match[1]!.split('.').at(-1)!)
      )
    ) {
      return {isEligible: false, reason: 'unverified-execution'};
    }
  }
  return {isEligible: true};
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
