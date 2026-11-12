import {RESERVED_PREFIX} from '#/emittedJavaScript.ts';
import {
  checkIsCellSourcePath,
  describeUnimportable,
  LANGUAGE_NAMES,
  readDependencySpecifier
} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {checkIsPythonKeyword} from '#/pythonChecker/pythonProject.ts';
import {computeSpan} from '#/sourcePositions.ts';
import {computeSqlExportRenameEdits, readSqlImport} from '#/sqlCells.ts';
import {mapTextSpan} from '#/textCells.ts';
import type {
  CellEdit,
  CellRenameChange,
  DefinitionTarget,
  RenameOutcome,
  TypeScriptRename,
  TypeScriptTextEdit,
  UnfollowedReader
} from '#/types/language.ts';
import {describeUnfollowedReaders} from '#/unfollowedReaders.ts';

/*
 * Types.
 */

type PlacedEdits =
  | {readonly kind: 'placed'; readonly change: CellRenameChange}
  | {readonly kind: 'refused'; readonly reason: string}
  | {readonly kind: 'unfollowed'; readonly reader: UnfollowedReader};

/*
 * Constants.
 */

const OVERLAP_REASON = 'The rename would change one place two different ways, so it changes nothing.';

/** A name declared in a package or the language itself, which no cell holds. */
export const OUTSIDE_NOTEBOOK_REASON = "It's declared outside this notebook, so it can't be renamed here.";

/** A name a cell can share in any of its languages, which `$` and a leading digit aren't. */
const SHARED_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const UNWRITABLE_NAME_REASON = 'Use letters, digits and underscores, not starting with a digit.';

/**
 * The editor asks before it renames, and a rename asks again. A name must be one every language a cell
 * shares it with can write and doesn't reserve, since a rename follows it into each.
 */
export function checkRenameName(newName: string): string | undefined {
  if (newName.startsWith(RESERVED_PREFIX)) {
    return `Names that start with \`${RESERVED_PREFIX}\` are Typerion's own, so a cell can't use one.`;
  }
  if (!SHARED_NAME_PATTERN.test(newName)) {
    return UNWRITABLE_NAME_REASON;
  }
  if (checkIsPythonKeyword(newName) || describeUnimportable(newName) !== undefined) {
    return describeReservedName(newName);
  }
  return undefined;
}

/*
 * Helpers.
 */

/** A rename starts at the definition, so a name a cell exports is renamed in every cell that imports it. */
export function describeRenameRefusal(
  target: DefinitionTarget,
  program: NotebookProgram
): string | undefined {
  switch (target.kind) {
    case 'cell': {
      const cell = program.cells.find(candidate => candidate.name === target.cell);
      return cell?.module.kind === 'source' || cell?.module.kind === 'text'
        ? undefined
        : "That name is defined outside a code cell, so it can't be renamed here.";
    }
    case 'export':
      return describeExportRefusal(target.cell, program);
    case 'node':
      return describeNodeRefusal(target.specifier);
    case 'declaration':
      return "That name comes from a package or the language itself, so it can't be renamed here.";
  }
}

/** Refused whole when any edit lands outside a cell's TypeScript, since half a rename breaks the notebook. */
export function computeRenameOutcome(
  rename: TypeScriptRename,
  program: NotebookProgram,
  files: ReadonlyMap<string, string>
): RenameOutcome {
  if (rename.kind === 'refused') {
    return rename;
  }
  const placed = [...rename.editsByPath].map(([path, edits]) => placeEdits(path, edits, program, files));
  const refused = placed.find(result => result.kind === 'refused');
  if (refused !== undefined) {
    return refused;
  }
  const order = program.cells.map(cell => cell.name);
  const unfollowed = placed
    .flatMap(result => (result.kind === 'unfollowed' ? [result.reader] : []))
    .toSorted((left, right) => order.indexOf(left.cell) - order.indexOf(right.cell));
  const reason = describeUnfollowedReaders(unfollowed);
  if (reason !== undefined) {
    return {kind: 'refused', reason, unfollowed};
  }
  const changes = mergeChanges(placed.flatMap(result => (result.kind === 'placed' ? [result.change] : [])));
  if (changes.some(change => checkHasOverlap(change.edits))) {
    return {kind: 'refused', reason: OVERLAP_REASON};
  }
  return {kind: 'renamed', changes};
}

/** One change per cell, with each edit once and in source order. */
function mergeChanges(changes: readonly CellRenameChange[]): readonly CellRenameChange[] {
  const cells = [...new Set(changes.map(change => change.cell))];
  return cells.map(cell => {
    const cellChanges = changes.filter(change => change.cell === cell);
    const edits = cellChanges.flatMap(change => change.edits);
    const unique = [...new Map(edits.map(edit => [`${edit.from}:${edit.to}:${edit.insert}`, edit])).values()];
    return {
      cell,
      source: cellChanges[0]?.source ?? '',
      edits: unique.toSorted((left, right) => left.from - right.from || left.to - right.to)
    };
  });
}

/** Edits sorted by start that touch one span twice, which no editor can apply as one change. */
function checkHasOverlap(edits: readonly CellEdit[]): boolean {
  return edits.some((edit, index) => {
    const previous = edits[index - 1];
    return previous !== undefined && (previous.to > edit.from || previous.from === edit.from);
  });
}

function placeEdits(
  path: string,
  edits: readonly TypeScriptTextEdit[],
  program: NotebookProgram,
  files: ReadonlyMap<string, string>
): PlacedEdits {
  const cell = program.cells.find(candidate => checkIsCellSourcePath(candidate, path));
  if (cell !== undefined) {
    return placeCellEdits(cell, edits, files.get(path) ?? '', program, path);
  }
  const shared = program.sharedModules.find(module => module.path === path);
  if (shared !== undefined) {
    return {kind: 'refused', reason: describeExportRefusal(shared.cell, program)};
  }
  const specifier = readDependencySpecifier(path);
  if (specifier !== undefined) {
    return {kind: 'refused', reason: describeNodeRefusal(specifier)};
  }
  return {kind: 'refused', reason: OUTSIDE_NOTEBOOK_REASON};
}

/** A text cell's edits map back only inside a live value, which its module copies as written. */
function placeCellEdits(
  cell: ProgramCell,
  edits: readonly TypeScriptTextEdit[],
  text: string,
  program: NotebookProgram,
  path: string
): PlacedEdits {
  const {module} = cell;
  if (module.kind === 'source') {
    const placed = edits.map(edit => ({...computeSpan(cell.source, edit.range), insert: edit.newText}));
    return {kind: 'placed', change: {cell: cell.name, source: cell.source, edits: placed}};
  }
  if (module.kind === 'text') {
    const placed = edits.map(edit => {
      const span = mapTextSpan(module.mapping, computeSpan(text, edit.range), path);
      return span === undefined ? undefined : {...span, insert: edit.newText};
    });
    if (placed.every(edit => edit !== undefined)) {
      return {kind: 'placed', change: {cell: cell.name, source: cell.source, edits: placed}};
    }
    return {
      kind: 'refused',
      reason: `A live value in \`${cell.name}\` reads this name in a way a rename can't follow.`
    };
  }
  if (module.kind === 'sql') {
    return placeSqlEdits(cell, edits, text, module.importSpan);
  }
  return {kind: 'refused', reason: describeExportRefusal(cell.name, program)};
}

/**
 * A query reads another cell's export through the import its module writes for it, so a rename of that
 * export renames it where the query names it.
 */
function placeSqlEdits(
  cell: ProgramCell,
  edits: readonly TypeScriptTextEdit[],
  text: string,
  importSpan: {readonly from: number; readonly to: number}
): PlacedEdits {
  const placed = edits.map(edit => {
    const span = computeSpan(text, edit.range);
    const lineStart = text.lastIndexOf('\n', span.from - 1) + 1;
    const lineEnd = text.indexOf('\n', span.to);
    const imported = readSqlImport(text.slice(lineStart, lineEnd));
    if (
      span.from < importSpan.from ||
      span.to > importSpan.to ||
      imported === undefined ||
      text.slice(span.from, span.to) !== imported.exportName
    ) {
      return undefined;
    }
    const queryEdits = computeSqlExportRenameEdits(
      cell.source,
      imported.cellName,
      imported.exportName,
      edit.newText
    );
    // An import with no mention of its export to edit is one the query reads another way.
    return queryEdits?.length === 0 ? undefined : queryEdits;
  });
  const followed = placed.filter(queryEdits => queryEdits !== undefined);
  if (followed.length !== placed.length) {
    return {kind: 'unfollowed', reader: {cell: cell.name, kind: 'sql'}};
  }
  return {kind: 'placed', change: {cell: cell.name, source: cell.source, edits: followed.flat()}};
}

function describeReservedName(name: string): string {
  return `\`${name}\` is a reserved word in Python or TypeScript.`;
}

/** Such a name is renamed in the cell that owns it, which TypeScript can't edit. */
function describeExportRefusal(cellName: string, program: NotebookProgram): string {
  const shared = program.sharedModules.find(module => module.cell === cellName);
  if (shared !== undefined) {
    return `The ${LANGUAGE_NAMES[shared.language]} cell \`${cellName}\` shares this name, so rename it there.`;
  }
  const cell = program.cells.find(candidate => candidate.name === cellName);
  if (cell?.module.kind === 'data') {
    return `The data cell \`${cellName}\` names this as a column, so rename the column there.`;
  }
  if (cell?.module.kind === 'sql') {
    return `The SQL cell \`${cellName}\` uses this name, so it can't be renamed from code.`;
  }
  return `\`${cellName}\` uses this name in a way a rename can't follow.`;
}

function describeNodeRefusal(specifier: string): string {
  return `It comes from \`${specifier}\`, which this notebook can't change.`;
}
