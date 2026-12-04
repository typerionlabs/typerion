import type {Notebook} from '@typerionlabs/format';
import {listTypeScriptExportPositions} from '@typerionlabs/format/cells';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import type {EmittedModule} from '#/emittedJavaScript.ts';
import {PROGRAM_ROOT} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computeSpan} from '#/sourcePositions.ts';
import type {BuiltNotebook} from '#/types/compile.ts';
import type {CellSpan, TypeScriptPosition} from '#/types/language.ts';

/*
 * Types.
 */

type DefinitionQuestion = TypeScriptPosition & {
  readonly cell: ProgramCell;
  readonly name: string;
  readonly positions: Map<string, CellSpan>;
};

type DefinitionQuestions = {
  readonly lines: string[];
  readonly questions: DefinitionQuestion[];
};

/*
 * Constants.
 */

const DEFINITION_PROBE_PATH = `${PROGRAM_ROOT}/definition-positions.ts`;

/**
 * Positions belong only to the compiled source snapshot, never to generated facades or another cell.
 * @sideEffect Queries the loaded compilers without replacing the live language program.
 */
export async function readDefinitionPositions(
  tools: CompileTools,
  notebook: Notebook,
  program: NotebookProgram,
  modules: ReadonlyMap<string, EmittedModule | undefined>
): Promise<BuiltNotebook['definitionPositionsByCell']> {
  const positionsByCell = new Map<string, ReadonlyMap<string, CellSpan>>();
  const pending: DefinitionQuestions = {lines: [], questions: []};
  for (const cell of program.cells) {
    if (cell.module.kind !== 'source') {
      continue;
    }
    // A cell whose JavaScript didn't read has an error that says so, and nothing to place.
    const module = modules.get(cell.name);
    if (module !== undefined && module.exportNames.length > 0) {
      positionsByCell.set(cell.name, readTypeScriptPositions(cell, module.exportNames, pending));
    }
  }
  const python = await readCompilers(tools).readPythonDefinitions(notebook);
  for (const cell of notebook.cells) {
    const declarations = CHECKING_LANGUAGES[cell.language].declarations;
    if (declarations === undefined) {
      continue;
    }
    const positions = declarations.readSourcePositions?.(cell.source) ?? python.get(cell.name);
    if (positions !== undefined) {
      positionsByCell.set(cell.name, positions);
    }
  }
  answerDefinitionQuestions(tools, program.files, pending);
  return positionsByCell;
}

/*
 * Helpers.
 */

function readTypeScriptPositions(
  cell: ProgramCell,
  names: readonly string[],
  pending: DefinitionQuestions
): Map<string, CellSpan> {
  const known = listTypeScriptExportPositions(cell.source);
  const positions = new Map<string, CellSpan>();
  const missing: string[] = [];
  for (const name of names) {
    const span = known?.get(name);
    if (span === undefined) {
      missing.push(name);
    } else {
      positions.set(name, span);
    }
  }
  appendDefinitionQuestions(cell, missing, positions, pending);
  return positions;
}

/** @sideEffect Appends questions for names the source lexer could not locate. */
function appendDefinitionQuestions(
  cell: ProgramCell,
  names: readonly string[],
  positions: Map<string, CellSpan>,
  pending: DefinitionQuestions
): void {
  if (names.length === 0) {
    return;
  }
  const namespace = `published_${pending.questions.length}`;
  pending.lines.push(`import * as ${namespace} from ${JSON.stringify(cell.path)};`);
  for (const name of names) {
    pending.questions.push({
      cell,
      name,
      positions,
      line: pending.lines.length,
      character: namespace.length + 2
    });
    pending.lines.push(`${namespace}[${JSON.stringify(name)}];`);
  }
}

/** @sideEffect Resolves real native targets in an isolated build-discovery project. */
function answerDefinitionQuestions(
  tools: CompileTools,
  sources: ReadonlyMap<string, string>,
  pending: DefinitionQuestions
): void {
  if (pending.questions.length === 0) {
    return;
  }
  const files = new Map(sources);
  files.set(DEFINITION_PROBE_PATH, pending.lines.join('\n'));
  readCompilers(tools).askImportDiscovery(files, session => {
    for (const question of pending.questions) {
      const locations = session.definition(DEFINITION_PROBE_PATH, {
        line: question.line,
        character: question.character
      });
      const location = locations[0];
      if (locations.length !== 1 || location?.path !== question.cell.path) {
        continue;
      }
      const span = computeSpan(question.cell.source, location.range);
      if (span.from >= 0 && span.to > span.from && span.to <= question.cell.source.length) {
        question.positions.set(question.name, span);
      }
    }
  });
}
