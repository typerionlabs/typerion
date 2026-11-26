/*
 * A problem's fix, worked out again against the notebook as it stands when the author presses it. An
 * `edit` fix holds while its cell is still the source its check read. A `share` fix shares a name from
 * the cell that defines it: a Python cell lists it in `__all__`, and a TypeScript cell exports its
 * declaration. Only a name the cell plainly defines at its top level gets one, since a wrong edit to
 * another cell costs more than no edit.
 */

import type {CellEdit, ProblemFix} from '@typerionlabs/compiler';
import type {Cell} from '@typerionlabs/format';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';

import type {LanguagePage} from '#/notebookLanguage.ts';

/*
 * Types.
 */

/** What applying a fix needs of the page: its cells, an edit, a reveal, and what each cell's check read. */
export type FixPage = Pick<LanguagePage, 'readNotebook' | 'editCell' | 'reveal'> & {
  readonly readCheckedSource: (cellName: string) => string | undefined;
  readonly addView: (cellName: string) => void;
};

/*
 * Constants.
 */

/** A Python cell's `__all__`, with its list or tuple's contents. */
const ALL_PATTERN = /^__all__\s*=\s*[[(]([^\])]*)[\])]/m;

/*
 * Helpers.
 */

/**
 * Applies `fix`, from a problem of `cellName`, and reveals where it changed, which focuses that place.
 * Does nothing when the fix no longer applies: its cell has moved on since the check, or the name it
 * shares isn't plainly defined any more.
 * @sideEffect Edits a cell and moves the focus to the edit.
 */
export function applyProblemFix(page: FixPage, cellName: string, fix: ProblemFix): void {
  const cells = page.readNotebook().cells;
  if (fix.kind === 'view') {
    const cell = cells.find(candidate => candidate.name === cellName);
    if (
      cell?.language === 'ts' &&
      cell.shell === undefined &&
      cell.source === page.readCheckedSource(cellName)
    ) {
      page.addView(cellName);
    }
    return;
  }
  const plan = planFix(cells, cellName, fix, page.readCheckedSource(cellName));
  const last = plan?.edits.at(-1);
  if (plan === undefined || last === undefined) {
    return;
  }
  page.editCell(plan.cellName, plan.edits);
  const end = last.from + last.insert.length;
  page.reveal(plan.cellName, {from: end, to: end});
}

/**
 * The cell a fix changes and how, or `undefined` once it no longer applies. `checkedSource` is the
 * source of `cellName` its check read.
 */
export function planFix(
  cells: readonly Cell[],
  cellName: string,
  fix: Exclude<ProblemFix, {readonly kind: 'view'}>,
  checkedSource: string | undefined
): {readonly cellName: string; readonly edits: readonly CellEdit[]} | undefined {
  if (fix.kind === 'edit') {
    const cell = cells.find(candidate => candidate.name === cellName);
    return cell !== undefined && cell.source === checkedSource ? {cellName, edits: fix.edits} : undefined;
  }
  const owner = cells.find(candidate => candidate.name === fix.cell);
  const edits = owner === undefined ? undefined : computeShareEdits(owner, fix.name);
  return owner === undefined || edits === undefined ? undefined : {cellName: owner.name, edits};
}

/** The edits that share `name` from `cell`, or none when it isn't defined at its top level as this reads. */
function computeShareEdits(cell: Cell, name: string): readonly CellEdit[] | undefined {
  if (cell.language === 'py') {
    return computePythonShareEdits(cell.source, name);
  }
  if (cell.language === 'ts') {
    return computeTypeScriptShareEdits(cell.source, name);
  }
  return undefined;
}

/** The name added to `__all__`, or a new `__all__` of just the name when there is none. */
function computePythonShareEdits(source: string, name: string): readonly CellEdit[] | undefined {
  const escaped = escapeRegExp(name);
  const definition = new RegExp(
    `^(?:${escaped}\\s*(?::[^=\\n]*)?=(?!=)|(?:async\\s+)?def\\s+${escaped}\\b|class\\s+${escaped}\\b|(?:from\\s+\\S+\\s+)?import\\s+.*\\b${escaped}\\b)`,
    'm'
  );
  if (!definition.test(source)) {
    return undefined;
  }
  const all = ALL_PATTERN.exec(source);
  if (all === null) {
    const separator = source === '' || source.endsWith('\n') ? '' : '\n';
    return [{from: source.length, to: source.length, insert: `${separator}__all__ = ['${name}']\n`}];
  }
  return [computeAllItemEdit(all, name)];
}

/** `name` in its quotes, added at the end of an existing `__all__`'s items. */
function computeAllItemEdit(all: RegExpExecArray, name: string): CellEdit {
  const items = all[1] ?? '';
  const quote = items.includes('"') && !items.includes("'") ? '"' : "'";
  const quoted = `${quote}${name}${quote}`;
  const itemsStart = all.index + all[0].length - 1 - items.length;
  const trimmed = items.trimEnd();
  if (trimmed.trim() === '') {
    return {from: itemsStart, to: itemsStart + items.length, insert: quoted};
  }
  const at = itemsStart + trimmed.length;
  return {from: at, to: at, insert: trimmed.endsWith(',') ? ` ${quoted}` : `, ${quoted}`};
}

/** `export ` before the name's top-level declaration. */
function computeTypeScriptShareEdits(source: string, name: string): readonly CellEdit[] | undefined {
  const declaration = new RegExp(
    `^(?:declare\\s+)?(?:const|let|var|(?:async\\s+)?function\\s*\\*?|(?:abstract\\s+)?class|type|interface|enum)\\s+${escapeRegExp(name)}(?![\\w$])`,
    'm'
  ).exec(source);
  return declaration === null
    ? undefined
    : [{from: declaration.index, to: declaration.index, insert: 'export '}];
}
