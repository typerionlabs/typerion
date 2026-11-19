import type {Cell} from '@typerionlabs/format';
import {listNativeImportedNames, listPythonExports, listRExports} from '@typerionlabs/format/cells';

import {PROGRAM_ROOT} from '#/notebookProgram.ts';
import type {NotebookProgram} from '#/notebookProgram.ts';
import type {SourceProblem, TypeScriptDiagnostic} from '#/types/compile.ts';
import type {NotebookImportAcquisition} from '#/types/notebookImports.ts';

/*
 * Types.
 */

/**
 * The probe a check adds for the names Python and R cells take from TypeScript cells and from
 * TypeScript-exports notebooks.
 */
export type CodeImportProbes = {
  readonly path: string;
  readonly text: string;
  readonly probes: readonly CodeImportProbe[];
};

export type CodeImportProbe = {
  readonly cell: string;
  readonly language: 'python' | 'r';
  readonly specifier: string;
  readonly name: string;
  readonly span: {readonly from: number; readonly to: number};
  /** Where the checker answers for this name, as offsets into the probe's text. */
  readonly answer: {readonly from: number; readonly to: number};
};

/*
 * Constants.
 */

/** The code of a Python or R cell's import of code from a TypeScript cell of its own notebook. */
export const CELL_CODE_IMPORT_CODE = 'typescript-cell-code-import';

/**
 * Among the cells the program checks, but never a cell's own path, since a cell's name starts with a letter.
 */
const PROBE_PATH = `${PROGRAM_ROOT}/cells/_native_code_imports.ts`;

/**
 * Whether a type is certainly a function or a class, which the runtime leaves behind for a Python or R
 * cell. `any`, `unknown`, `never` and a union with data stay the run's to judge, since only the value
 * decides, so the check never refuses what the run would take.
 */
const IS_CODE =
  'type $IsCode<T> = 0 extends 1 & T ? false : [T] extends [never] ? false : ' +
  '[T] extends [(...args: never[]) => unknown] ? true : ' +
  '[T] extends [abstract new (...args: never[]) => unknown] ? true : false;';

/** TypeScript's "is not assignable", its answer that a probed name is code. */
const NOT_ASSIGNABLE_CODE = 2322;

const LANGUAGE_NAMES = {python: 'Python', r: 'R'} as const;

const JAVASCRIPT_NAME_PATTERN = /^[A-Za-z_$][\w$]*$/;

const CELL_PREFIX = 'cell:';

/** TypeScript's message for an import of a name a cell's module doesn't hold. */
const MISSING_MEMBER_PATTERN = /^Module '"cell:([^"]+)"' has no exported member '([^']+)'/;

const NATIVE_EXPORTS = {py: listPythonExports, r: listRExports} as const;

/** Why a name a Python or R notebook shares as code stays there, and what a TypeScript cell can do. */
const NOTEBOOK_CODE_REASONS = {
  py: 'is Python code, such as a function or a class, and only data crosses between Python and TypeScript. Import a value it shares instead, or call it from a Python cell.',
  r: 'is R code or an R object, such as a function or a model, and only data crosses between R and other cells. Import a value it shares instead, or call it from an R cell.'
} as const;

/** TypeScript's message for an import of a name an imported notebook's module doesn't hold. */
const MISSING_NOTEBOOK_MEMBER_PATTERN = /^Module '"(typerion:[^"]+)"' has no exported member '([^']+)'/;

/**
 * A notebook import of code can't run at all, so it stops the run. A cell's import of code fails in that
 * cell alone at run time, with the run's own sentence, so the rest of the notebook still runs.
 */
const CODE_IMPORT_CODES = {notebook: 'typescript-code-import', cell: CELL_CODE_IMPORT_CODE} as const;

/*
 * Helpers.
 */

/**
 * A probe for each name a Python or R cell takes from a TypeScript cell or from a notebook whose
 * exports cell is TypeScript, or `undefined` when no cell takes one, so a check without such an import
 * carries no extra file.
 */
export function computeCodeImportProbes(
  cells: readonly Cell[],
  acquired: NotebookImportAcquisition
): CodeImportProbes | undefined {
  const imported = cells.flatMap(cell => {
    if (cell.language !== 'py' && cell.language !== 'r') {
      return [];
    }
    const language: CodeImportProbe['language'] = cell.language === 'py' ? 'python' : 'r';
    return listNativeImportedNames(cell.source, language)
      .filter(
        entry =>
          JAVASCRIPT_NAME_PATTERN.test(entry.name) &&
          checkIsTypeScriptModule(cells, acquired, entry.specifier)
      )
      .map(({specifier, name, from, to}) => ({cell: cell.name, language, specifier, name, span: {from, to}}));
  });
  return imported.length === 0 ? undefined : computeProbes(imported);
}

/**
 * A probe for each name each TypeScript cell in `owners` exports, which tells which of them are code, so
 * a sentence about what a cell shares with R lists only what reaches R. A check makes one only to word
 * a problem, so a notebook without one carries no extra file.
 */
export function computeCodeExportProbes(
  owners: readonly {readonly cell: string; readonly names: readonly string[]}[]
): CodeImportProbes | undefined {
  const exported = owners.flatMap(({cell, names}) =>
    names
      .filter(name => JAVASCRIPT_NAME_PATTERN.test(name))
      .map(name => ({
        cell,
        language: 'r' as const,
        specifier: `${CELL_PREFIX}${cell}`,
        name,
        span: {from: 0, to: 0}
      }))
  );
  return exported.length === 0 ? undefined : computeProbes(exported);
}

/** The names `probes` found to be code, by the cell that exports them. */
export function readCodeExportNames(
  probes: CodeImportProbes,
  diagnostics: readonly TypeScriptDiagnostic[]
): ReadonlyMap<string, ReadonlySet<string>> {
  const code = probes.probes.filter(probe => checkIsAnsweredCode(probes, probe, diagnostics));
  return new Map(
    [...new Set(code.map(probe => probe.cell))].map(cell => [
      cell,
      new Set(code.filter(probe => probe.cell === cell).map(probe => probe.name))
    ])
  );
}

/**
 * The names the checker found to be code, as problems at the name in each cell, and every diagnostic
 * not from the probe, which the check places as it always has.
 */
export function describeCodeImports(
  probes: CodeImportProbes | undefined,
  diagnostics: readonly TypeScriptDiagnostic[]
): {readonly problems: readonly SourceProblem[]; readonly diagnostics: readonly TypeScriptDiagnostic[]} {
  if (probes === undefined) {
    return {problems: [], diagnostics};
  }
  const problems = probes.probes
    .filter(probe => checkIsAnsweredCode(probes, probe, diagnostics))
    .map(({cell, language, specifier, name, span}): SourceProblem => {
      const source = specifier.startsWith(CELL_PREFIX) ? 'cell' : 'notebook';
      return {
        cell,
        span,
        severity: 'error',
        code: CODE_IMPORT_CODES[source],
        message: `\`${name}\` in ${specifier} is TypeScript code, such as a function or a class, and only data crosses between ${LANGUAGE_NAMES[language]} and TypeScript. Import a value it shares instead, or call it from a TypeScript cell.`
      };
    });
  return {problems, diagnostics: diagnostics.filter(diagnostic => diagnostic.fileName !== probes.path)};
}

/** Whether `specifier` names a TypeScript cell of this notebook, or a notebook whose exports cell is one. */
export function checkIsTypeScriptModule(
  cells: readonly Cell[],
  acquired: NotebookImportAcquisition,
  specifier: string
): boolean {
  if (specifier.startsWith(CELL_PREFIX)) {
    const name = specifier.slice(CELL_PREFIX.length);
    return cells.some(cell => cell.name === name && cell.language === 'ts');
  }
  const dependency = acquired.imports.get(specifier);
  if (dependency?.kind !== 'notebook') {
    return false;
  }
  const {notebook, entryCell} = dependency.node;
  return notebook.cells.find(cell => cell.name === entryCell)?.language === 'ts';
}

/**
 * Why a TypeScript cell can't import a name a Python or R cell, or a notebook whose exports cell is one,
 * shares as code, from TypeScript's message that the module lacks it, or `undefined` for any other
 * message.
 */
export function describeTypeScriptCodeImport(
  message: string,
  layout: Pick<NotebookProgram, 'sharedModules'>,
  acquired: NotebookImportAcquisition
): string | undefined {
  const notebookCode = describeNotebookCodeImport(message, acquired);
  if (notebookCode !== undefined) {
    return notebookCode;
  }
  const [, owner, name] = MISSING_MEMBER_PATTERN.exec(message) ?? [];
  const module = layout.sharedModules.find(candidate => candidate.cell === owner);
  if (name === undefined || module?.codeNames.includes(name) !== true) {
    return undefined;
  }
  if (module.language === 'r') {
    return `\`${name}\` in ${module.cell} is R code or an R object, such as a function or a model, and only data crosses between R and other cells. Share what it computes instead.`;
  }
  return `\`${name}\` in ${module.cell} is Python code, such as a function or a class, and only data crosses between Python and TypeScript cells. Share what it computes instead.`;
}

/**
 * Why a TypeScript cell can't import a name an imported notebook's Python or R exports cell shares. The
 * notebook's module holds every name it shares as data, so one it shares but lacks is code.
 */
function describeNotebookCodeImport(
  message: string,
  acquired: NotebookImportAcquisition
): string | undefined {
  const [, specifier = '', name] = MISSING_NOTEBOOK_MEMBER_PATTERN.exec(message) ?? [];
  const entry = readNativeEntryCell(acquired, specifier);
  if (
    name === undefined ||
    entry === undefined ||
    !NATIVE_EXPORTS[entry.language](entry.source).includes(name)
  ) {
    return undefined;
  }
  return `\`${name}\` in ${specifier} ${NOTEBOOK_CODE_REASONS[entry.language]}`;
}

/** The exports cell of the notebook `specifier` imports, when it is a Python or R cell. */
function readNativeEntryCell(
  acquired: NotebookImportAcquisition,
  specifier: string
): {readonly language: 'py' | 'r'; readonly source: string} | undefined {
  const dependency = acquired.imports.get(specifier);
  if (dependency?.kind !== 'notebook') {
    return undefined;
  }
  const {notebook, entryCell} = dependency.node;
  const entry = notebook.cells.find(cell => cell.name === entryCell);
  return entry?.language === 'py' || entry?.language === 'r'
    ? {language: entry.language, source: entry.source}
    : undefined;
}

function computeProbes(imported: readonly Omit<CodeImportProbe, 'answer'>[]): CodeImportProbes {
  const imports = imported.map(
    ({specifier, name}, index) => `import {${name} as $${index}} from ${JSON.stringify(specifier)};`
  );
  const checks = imported.map(
    (_, index) => `const $probe${index}: false = null as unknown as $IsCode<typeof $${index}>;`
  );
  const text = [IS_CODE, ...imports, ...checks, 'export {};', ''].join('\n');
  return {
    path: PROBE_PATH,
    text,
    // Each check names its own `$probe`, so it occurs once in the text.
    probes: imported.map((entry, index) => {
      const check = checks[index] ?? '';
      const from = text.indexOf(check);
      return {...entry, answer: {from, to: from + check.length}};
    })
  };
}

/** Whether the checker answered that `probe`'s name is code. */
function checkIsAnsweredCode(
  probes: CodeImportProbes,
  probe: CodeImportProbe,
  diagnostics: readonly TypeScriptDiagnostic[]
): boolean {
  return diagnostics.some(
    diagnostic =>
      diagnostic.fileName === probes.path &&
      diagnostic.code === NOT_ASSIGNABLE_CODE &&
      diagnostic.pos >= probe.answer.from &&
      diagnostic.pos < probe.answer.to
  );
}
