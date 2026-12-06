/*
 * An R cell that reads, without importing it, a name a cell above it defines or shares. R cells share no
 * variables, so R looks the name up in its packages instead. Where a package's dataset has that name,
 * such as `datasets::penguins`, it stands in for the cell's data without an error. Any other such name
 * fails as R runs it, with the same sentence.
 */

import type {Cell} from '@typerionlabs/format';
import {
  blankRStringsAndComments,
  describeMissingNameImport,
  findMissingNameImport
} from '@typerionlabs/format/cells';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';

import type {ProblemFix, SourceProblem, ValueExports} from '#/types/compile.ts';

/*
 * Constants.
 */

const UNIMPORTED_CODE = 'r-unimported';

/**
 * The datasets R reads by name without a `library()` call, in R 4.6, and the data of tidyverse's core
 * packages once a cell attaches them. A cell that reads one of these names without importing it runs on
 * that data.
 */
const R_DATA_NAMES: ReadonlySet<string> = new Set(
  [
    'AirPassengers BJsales BJsales.lead BOD CO2 ChickWeight DNase EuStockMarkets Formaldehyde',
    'HairEyeColor Harman23.cor Harman74.cor Indometh InsectSprays JohnsonJohnson LakeHuron',
    'LifeCycleSavings Loblolly Nile Orange OrchardSprays PlantGrowth Puromycin Seatbelts Theoph',
    'Titanic ToothGrowth UCBAdmissions UKDriverDeaths UKgas USAccDeaths USArrests USJudgeRatings',
    'USPersonalExpenditure UScitiesD VADeaths WWWusage WorldPhones ability.cov airmiles airquality',
    'anscombe attenu attitude austres beaver1 beaver2 cars chickwts co2 crimtab discoveries esoph',
    'euro euro.cross eurodist faithful fdeaths freeny freeny.x freeny.y gait infert iris iris3',
    'islands ldeaths lh longley lynx mdeaths morley mtcars nhtemp nottem npk occupationalStatus',
    'penguins penguins_raw precip presidents pressure quakes randu rivers rock sleep stack.loss',
    'stack.x stackloss state.abb state.area state.center state.division state.name state.region',
    'state.x77 sunspot.m2014 sunspot.month sunspot.year sunspots swiss treering trees uspop volcano',
    'warpbreaks women diamonds economics economics_long faithfuld luv_colours midwest mpg msleep',
    'presidential seals txhousing band_instruments band_instruments2 band_members starwars storms',
    'billboard cms_patient_care cms_patient_experience construction fish_encounters household',
    'population relig_income smiths table1 table2 table3 table4a table4b table5 us_rent_income who',
    'who2 world_bank_pop gss_cat fruit sentences words lakers'
  ]
    .join(' ')
    .split(' ')
);

/** A definition at the start of an unindented line, as a cell's top level writes one. */
const TOP_LEVEL_DEFINITION = /^([A-Za-z.][\w.]*)\s*(?:<<?-|=(?!=))/gm;

/** The code just before a package name, which names a package rather than reading a value. */
const PACKAGE_CALL_BEFORE = /\b(?:library|require|requireNamespace|loadNamespace)\(\s*$/;

/*
 * Helpers.
 */

/**
 * Each R cell's first read of a dataset's name that a cell above it shares or defines at its top level,
 * which the cell neither imports nor defines before reading it. A call is left alone, since it reads a
 * function rather than data.
 */
export async function computeRUnimportedProblems(
  cells: readonly Cell[],
  valueExportsByCell: ReadonlyMap<string, ValueExports>
): Promise<readonly SourceProblem[]> {
  const problems = await Promise.all(
    cells.map(async (cell, index) => {
      if (cell.language !== 'r') {
        return [];
      }
      const names = listNamesAbove(cells.slice(0, index), valueExportsByCell);
      const code = blankRStringsAndComments(cell.source);
      const found = await Promise.all(names.map(name => describeUnimportedRead(cells, cell, code, name)));
      return found.filter(problem => problem !== undefined);
    })
  );
  return problems.flat();
}

/** The dataset names the cells above share, or their R cells define at their top level. */
function listNamesAbove(
  above: readonly Cell[],
  valueExportsByCell: ReadonlyMap<string, ValueExports>
): readonly string[] {
  const names = above.flatMap(cell => [
    ...(valueExportsByCell.get(cell.name)?.names ?? []),
    ...(cell.language === 'r' ? listTopLevelDefinitions(cell.source) : [])
  ]);
  return [...new Set(names)].filter(name => R_DATA_NAMES.has(name));
}

function listTopLevelDefinitions(source: string): readonly string[] {
  const code = blankRStringsAndComments(source);
  return [...code.matchAll(TOP_LEVEL_DEFINITION)].map(match => match[1]!);
}

async function describeUnimportedRead(
  cells: readonly Cell[],
  cell: Cell,
  code: string,
  name: string
): Promise<SourceProblem | undefined> {
  const read = findUnimportedRead(code, cell.source, name);
  if (read === undefined) {
    return undefined;
  }
  const imported = await findMissingNameImport(cells, cell.name, name);
  if (imported === undefined || imported.move !== undefined) {
    return undefined;
  }
  return {
    cell: cell.name,
    span: {from: read, to: read + name.length},
    severity: 'warning',
    code: UNIMPORTED_CODE,
    message: describeMissingNameImport(imported),
    fixes: [computeFix(name, imported)]
  };
}

function computeFix(
  name: string,
  imported: {readonly line: string; readonly share?: {readonly cell: string; readonly name: string}}
): ProblemFix {
  if (imported.share !== undefined) {
    return {
      kind: 'share',
      title: `Export ${name} from ${imported.share.cell}`,
      cell: imported.share.cell,
      name: imported.share.name
    };
  }
  return {kind: 'edit', title: `Import ${name}`, edits: [{from: 0, to: 0, insert: `${imported.line}\n`}]};
}

/**
 * Where `code` first reads `name` as a value before its own definition, or `undefined`. A cell that binds
 * the name any other way, as a function's parameter, a loop's variable, with `->` or with `assign`, is
 * left alone, since where that binding takes effect can't be read from the text.
 */
function findUnimportedRead(code: string, source: string, name: string): number | undefined {
  const escaped = escapeRegExp(name);
  const isBoundOtherwise = [
    new RegExp(`->>?\\s*${escaped}(?![\\w.])`),
    new RegExp(`\\bfor\\s*\\(\\s*${escaped}\\s+in\\b`),
    new RegExp(`(?:\\bfunction|\\\\)\\s*\\([^)]*(?<![\\w.])${escaped}\\s*[,=)]`)
  ].some(pattern => pattern.test(code));
  if (isBoundOtherwise || new RegExp(`\\bassign\\(\\s*["']${escaped}["']`).test(source)) {
    return undefined;
  }
  const definition = new RegExp(`(?<![\\w.$@])${escaped}\\s*(?:<<?-|=(?!=))`, 'g');
  const defined = [...code.matchAll(definition)].find(match => checkIsStatementStart(code, match.index));
  const reads = new RegExp(`(?<![\\w.$@])(?<!::)${escaped}(?![\\w.]|\\s*(?:::|\\(|=(?!=)|<<?-))`, 'g');
  return [...code.matchAll(reads)]
    .map(match => match.index)
    .find(
      offset =>
        !PACKAGE_CALL_BEFORE.test(code.slice(0, offset)) &&
        (defined === undefined || checkIsReadFirst(code, offset, defined.index, defined[0].length))
    );
}

/** Whether a read at `offset` runs before the definition at `from`: above it, or on its right side. */
function checkIsReadFirst(code: string, offset: number, from: number, length: number): boolean {
  if (offset < from) {
    return true;
  }
  const lineEnd = code.indexOf('\n', from);
  return offset >= from + length && (lineEnd === -1 || offset < lineEnd);
}

/** Whether `offset` starts a statement: first on its line, or after a semicolon or an opening brace. */
function checkIsStatementStart(code: string, offset: number): boolean {
  return /(?:^|[\n;{])\s*$/.test(code.slice(0, offset));
}
