import {LANGUAGE_SYNTAX} from '#/cells/importLine.ts';
import type {Cell} from '#/types/notebook.ts';

/*
 * Helpers.
 */

/** A missing name's remedy, only when another cell provides evidence for it. */
export async function findMissingNameImport(
  cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[],
  cellName: string,
  name: string
): Promise<
  | {
      readonly line: string;
      readonly move?: string;
      readonly share?: {readonly cell: string; readonly name: string; readonly instruction: string};
    }
  | undefined
> {
  const index = cells.findIndex(cell => cell.name === cellName);
  const cell = cells[index];
  if (cell === undefined) {
    return undefined;
  }
  const above = cells.slice(0, index).toReversed();
  const others = [...above, ...cells.slice(index + 1)];
  const packageImport = others
    .filter(owner => owner.language === cell.language)
    .map(owner => LANGUAGE_SYNTAX[owner.language].readPackageImport?.(owner.source, name))
    .find(line => line !== undefined);
  if (packageImport !== undefined) {
    return {line: packageImport};
  }
  const owner =
    (await findExportingCell(others, name)) ??
    others.find(candidate => LANGUAGE_SYNTAX[candidate.language].checkDefinesName?.(candidate.source, name));
  if (owner === undefined) {
    return undefined;
  }
  const line = LANGUAGE_SYNTAX[cell.language].writeCellImport?.(owner.name, name);
  if (line === undefined) {
    return undefined;
  }
  const move = above.includes(owner) ? {} : {move: owner.name};
  if ((await listExports(owner)).includes(name)) {
    return {line, ...move};
  }
  return {
    line,
    ...move,
    share: {
      cell: owner.name,
      name,
      instruction: LANGUAGE_SYNTAX[owner.language].describeShare(owner.name, name)
    }
  };
}

/** The same explanation accompanies a check and an uncaught missing-name error. */
export function describeMissingNameImport(imported: {
  readonly line: string;
  readonly move?: string;
  readonly share?: {readonly instruction: string};
}): string {
  const instructions = [
    ...(imported.move === undefined ? [] : [`move cell \`${imported.move}\` above this cell`]),
    ...(imported.share === undefined ? [] : [imported.share.instruction]),
    `add \`${imported.line}\` in this cell`
  ];
  return `Each cell imports what it uses, so ${instructions.join(' and then ')}.`;
}

/** Recognizes only undefined-name errors, not arbitrary quoted words in an exception. */
export function readMissingName(message: string): string | undefined {
  return /(?:NameError: name ['"]([^'"]+)['"] is not defined|ReferenceError: (?:Can't find variable: )?([\w$]+)(?: is not defined)?|object ['"]([^'"]+)['"] not found|could not find function "([^"]+)"|Cannot find name '([^']+)'|Name `([^`]+)` (?:is not defined|used when not defined|is not resolved)|Unresolved reference `([^`]+)`)/
    .exec(message)
    ?.slice(1)
    .find(name => name !== undefined);
}

async function listExports(cell: Pick<Cell, 'language' | 'source'>): Promise<readonly string[]> {
  return (await LANGUAGE_SYNTAX[cell.language].listValueExports?.(cell.source)) ?? [];
}

async function findExportingCell(
  cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[],
  name: string
): Promise<Pick<Cell, 'name' | 'language' | 'source'> | undefined> {
  for (const cell of cells) {
    if ((await listExports(cell)).includes(name)) {
      return cell;
    }
  }
  return undefined;
}
