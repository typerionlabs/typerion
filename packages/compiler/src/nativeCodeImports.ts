import type {Cell} from '@typerionlabs/format';
import {listNativeImportedNames} from '@typerionlabs/format/cells';

import {PROGRAM_ROOT} from '#/notebookProgram.ts';
import type {SourceProblem, TypeScriptDiagnostic} from '#/types/compile.ts';
import type {NotebookImportAcquisition} from '#/types/notebookImports.ts';

/*
 * Types.
 */

/** The probe a check adds for the names Python and R cells take from TypeScript-exports notebooks. */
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

/*
 * Helpers.
 */

/**
 * A probe for each name a Python or R cell takes from a notebook whose exports cell is TypeScript, or
 * `undefined` when no cell takes one, so a check without such an import carries no extra file.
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
          JAVASCRIPT_NAME_PATTERN.test(entry.name) && checkIsTypeScriptExports(acquired, entry.specifier)
      )
      .map(({specifier, name, from, to}) => ({cell: cell.name, language, specifier, name, span: {from, to}}));
  });
  if (imported.length === 0) {
    return undefined;
  }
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
  const answers = diagnostics.filter(
    diagnostic => diagnostic.fileName === probes.path && diagnostic.code === NOT_ASSIGNABLE_CODE
  );
  const problems = probes.probes
    .filter(probe =>
      answers.some(diagnostic => diagnostic.pos >= probe.answer.from && diagnostic.pos < probe.answer.to)
    )
    .map(({cell, language, specifier, name, span}): SourceProblem => ({
      cell,
      span,
      severity: 'error',
      code: 'typescript-code-import',
      message: `\`${name}\` in ${specifier} is TypeScript code, such as a function or a class, and only data crosses between ${LANGUAGE_NAMES[language]} and TypeScript. Import a value it shares instead, or call it from a TypeScript cell.`
    }));
  return {problems, diagnostics: diagnostics.filter(diagnostic => diagnostic.fileName !== probes.path)};
}

function checkIsTypeScriptExports(acquired: NotebookImportAcquisition, specifier: string): boolean {
  const dependency = acquired.imports.get(specifier);
  if (dependency?.kind !== 'notebook') {
    return false;
  }
  const {notebook, entryCell} = dependency.node;
  return notebook.cells.find(cell => cell.name === entryCell)?.language === 'ts';
}
