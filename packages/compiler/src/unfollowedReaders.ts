/*
 * The cells that read a renamed name in a way no checker follows, and the one sentence that names them:
 * an SQL query that reads it some other way, or an R cell's `cell.<owner>::<name>`, since no checker
 * answers for R. A rename collects every such cell before it refuses, so an author fixes them at once.
 */

import {blankRStringsAndComments} from '@typerionlabs/format/cells';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';

import {computeCellModule} from '#/pythonChecker/pythonProject.ts';
import type {LanguageQuestion} from '#/types/checker.ts';
import type {CellSpan, UnfollowedReader} from '#/types/language.ts';

/*
 * Types.
 */

/** An R cell that reads a name, with where it first does, which a search lists it at. */
export type RReader = UnfollowedReader & {
  readonly kind: 'r';
  readonly source: string;
  readonly span: CellSpan;
};

/**
 * What a sentence about unfollowed readers names: its subject, such as "The R cells", the cells in the
 * order given, and how many more it counts rather than names.
 */
export type ReaderParts = {
  readonly subject: string;
  readonly named: readonly UnfollowedReader[];
  readonly more: number;
};

/*
 * Constants.
 */

const KIND_NAMES = {sql: 'SQL', r: 'R'} as const;

/** The most cells a refusal names before it counts the rest. */
const MAX_NAMED = 3;

/** The longest cell name a refusal quotes whole. A longer one keeps its start and its end. */
const MAX_QUOTED_LENGTH = 40;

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
): readonly RReader[] {
  const read = new RegExp(
    `(?<![\\w.])cell\\.${escapeRegExp(computeCellModule(owner))}:::?${escapeRegExp(name)}(?![\\w.])`
  );
  return cells.flatMap((cell): readonly RReader[] => {
    const language = cell.language;
    switch (language) {
      case 'r': {
        const first = read.exec(blankRStringsAndComments(cell.source));
        if (first === null) {
          return [];
        }
        const span = {from: first.index, to: first.index + first[0].length};
        return [{cell: cell.name, kind: 'r', source: cell.source, span}];
      }
      case 'ts':
      case 'py':
      case 'lua':
      case 'sql':
      case 'md':
      case 'data':
        return [];
      default: {
        const unhandled: never = language;
        throw new Error(`Unknown language: ${String(unhandled)}.`);
      }
    }
  });
}

/**
 * The parts every sentence about unfollowed readers shares, so a rename's refusal and a search's line
 * never disagree: a subject that names the cells' one kind, or none for a mix, and the cells in the order
 * given, named up to `cap` when the caller limits them.
 */
export function computeReaderParts(readers: readonly UnfollowedReader[], cap?: number): ReaderParts {
  const named = cap === undefined ? readers : readers.slice(0, cap);
  const [first] = readers;
  const isOneKind = first !== undefined && readers.every(reader => reader.kind === first.kind);
  const cells = readers.length === 1 ? 'cell' : 'cells';
  const subject = isOneKind ? `The ${KIND_NAMES[first.kind]} ${cells}` : 'The cells';
  return {subject, named, more: readers.length - named.length};
}

/**
 * Why a rename refuses for the cells that read its name in a way it can't follow, in the order given:
 * one named with where to change it, up to three named, then a count of the rest.
 */
export function describeUnfollowedReaders(readers: readonly UnfollowedReader[]): string | undefined {
  const {subject, named, more} = computeReaderParts(readers, MAX_NAMED);
  const [first] = named;
  if (first === undefined) {
    return undefined;
  }
  if (readers.length === 1) {
    return `${subject} ${shortenCellName(first.cell)} reads this name in a way a rename can't follow. Change it in that cell by hand first, then rename it here.`;
  }
  return `${subject} ${listCellNames(named, more)} read this name in a way a rename can't follow. Change it in those cells by hand first, then rename it here.`;
}

/** Names, then how many more: "a and b", "a, b and c", "a, b, c and 2 more". */
function listCellNames(named: readonly UnfollowedReader[], more: number): string {
  const names = named.map(reader => shortenCellName(reader.cell));
  if (more > 0) {
    return `${names.join(', ')} and ${more} more`;
  }
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

/**
 * A cell's name as plain text, since a refusal shows as
 * it's written, cut in its middle past `MAX_QUOTED_LENGTH`.
 */
function shortenCellName(name: string): string {
  if (name.length <= MAX_QUOTED_LENGTH) {
    return name;
  }
  const kept = Math.floor((MAX_QUOTED_LENGTH - 1) / 2);
  return `${name.slice(0, kept)}…${name.slice(-kept)}`;
}
