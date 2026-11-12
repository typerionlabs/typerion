import * as v from 'valibot';

import {checkIsReadLockKey} from '#/closingBlocks.ts';
import {NotebookWriteError, RESERVED_KEYS} from '#/problems.ts';
import {readNotebookFile} from '#/readNotebookFile.ts';
import {notebookSchema} from '#/schemas/notebook.ts';
import type {LockTables, Notebook} from '#/types/notebook.ts';

/*
 * Constants.
 */

/** The front matter keys the format reads, which kept keys can't reuse. */
const FRONT_MATTER_KEYS: ReadonlySet<string> = new Set(['typerion', 'title', 'summary', 'preview']);

const PIN_TABLES = ['imports', 'data'] as const;

/*
 * Helpers.
 */

export function checkNotebook(notebook: Notebook): void {
  // Before the schema, whose records drop reserved keys and would then misname the problem.
  checkKeptKeys(notebook);
  const parsed = v.safeParse(notebookSchema, notebook);
  if (!parsed.success) {
    const [issue] = parsed.issues;
    throw new NotebookWriteError(
      'invalid-notebook',
      `The notebook's \`${v.getDotPath(issue) ?? ''}\` ${issue.message}`
    );
  }
  const names = new Set<string>();
  for (const {name} of notebook.cells) {
    if (names.has(name)) {
      throw new NotebookWriteError('duplicate-cell-name', `Two cells are named "${name}".`);
    }
    names.add(name);
  }
  if (notebook.preview !== undefined && !names.has(notebook.preview)) {
    throw new NotebookWriteError(
      'unknown-preview-cell',
      `The preview names the cell ${notebook.preview}, which the notebook doesn't have.`
    );
  }
}

export function checkReadsBack(notebook: Notebook, text: string): void {
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    const [problem] = read.problems;
    throw new NotebookWriteError(
      'read-back-differs',
      `The file would not read back, on line ${problem.line}: ${problem.message}`
    );
  }
  if (!checkIsSameValue(read.notebook, omitEmptyPins(notebook))) {
    throw new NotebookWriteError('read-back-differs', 'The file would read back as a different notebook.');
  }
}

/** A writer leaves out an empty pin table, so the file reads back without it. */
function omitEmptyPins(notebook: Notebook): Notebook {
  const lock = {...notebook.lock};
  for (const table of PIN_TABLES) {
    const pins = lock[table];
    if (pins !== undefined && Object.keys(pins).length === 0) {
      delete lock[table];
    }
  }
  return {...notebook, lock};
}

/** A missing key equals one set to `undefined`, as the model treats them. */
export function checkIsSameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.toISOString() === right.toISOString();
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  return checkIsSameObject(left, right);
}

/** Keys the format reads, or an object treats as special, would read back as something else or as nothing. */
function checkKeptKeys(notebook: Notebook): void {
  const frontMatterKey = listOwnKeys(notebook.frontMatter).find(
    key => FRONT_MATTER_KEYS.has(key) || RESERVED_KEYS.has(key)
  );
  if (frontMatterKey !== undefined) {
    throw new NotebookWriteError('reserved-key', `The kept front matter can't hold \`${frontMatterKey}\`.`);
  }
  const lockKey = listOwnKeys(notebook.lock?.kept).find(
    key => checkIsReadLockKey(key) || RESERVED_KEYS.has(key)
  );
  if (lockKey !== undefined) {
    throw new NotebookWriteError('reserved-key', `The lock's kept tables can't hold \`${lockKey}\`.`);
  }
  const packageName = [notebook.lock?.packages, notebook.lock?.resolved]
    .flatMap(listPackageNames)
    .find(name => RESERVED_KEYS.has(name));
  if (packageName !== undefined) {
    throw new NotebookWriteError('reserved-key', `The lock can't name a package \`${packageName}\`.`);
  }
}

function listPackageNames(tables: LockTables | undefined): readonly string[] {
  return listOwnKeys(tables).flatMap(ecosystem => listOwnKeys(Reflect.get(tables ?? {}, ecosystem)));
}

/** Own keys, `__proto__` included, of a value the schema hasn't checked yet. */
function listOwnKeys(value: unknown): readonly string[] {
  return typeof value === 'object' && value !== null ? Object.getOwnPropertyNames(value) : [];
}

function checkIsSameObject(left: object, right: object): boolean {
  if (Array.isArray(left) !== Array.isArray(right)) {
    return false;
  }
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(key => checkIsSameValue(Reflect.get(left, key), Reflect.get(right, key)));
}
