/*
 * The R cells that read a name as `cell.<owner>::<name>`. No checker answers for R, so a rename
 * refuses when any reads its name, since it can't verify the edit there.
 */

import {blankRStringsAndComments} from '@typerionlabs/format/cells';

import {computeCellModule} from '#/pythonChecker/pythonProject.ts';
import type {LanguageQuestion} from '#/types/checker.ts';

/*
 * Constants.
 */

const REGEXP_SPECIALS = /[.*+?^${}()|[\]\\]/g;

/*
 * Helpers.
 */

/**
 * The R cells that read `name` from `owner`, in the notebook's order. A read inside code that never
 * runs counts too: a rename that refuses is safe, while one that edits past a read leaves it broken.
 */
export function listRReaders(
  cells: LanguageQuestion['notebook']['cells'],
  owner: string,
  name: string
): readonly string[] {
  const read = new RegExp(
    `(?<![\\w.])cell\\.${escapeRegExp(computeCellModule(owner))}:::?${escapeRegExp(name)}(?![\\w.])`
  );
  return cells.flatMap(cell =>
    cell.language === 'r' && read.test(blankRStringsAndComments(cell.source)) ? [cell.name] : []
  );
}

/** Why a rename refuses for the first R cell that reads its name. */
export function describeUnfollowedReaders(readers: readonly string[]): string | undefined {
  const [first] = readers;
  if (first === undefined) {
    return undefined;
  }
  return `The R cell \`${first}\` reads this name in a way a rename can't follow. Change the name in the cell and here by hand.`;
}

function escapeRegExp(text: string): string {
  return text.replace(REGEXP_SPECIALS, '\\$&');
}
