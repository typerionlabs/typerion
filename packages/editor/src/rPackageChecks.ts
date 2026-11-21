/*
 * An R cell's packages, checked against webR's build of CRAN before R runs, so a package the browser
 * can't install shows as the author types. The runtime reads the repository's index only once an
 * author works in an R cell that names a package the lock doesn't pin, and a reader never asks it to.
 */

import type {Lock} from '@typerionlabs/format';
import {listRPackageUses} from '@typerionlabs/format/cells';
import type {RPackageUse} from '@typerionlabs/format/cells';
import {MAX_CHECKED_R_PACKAGES} from '@typerionlabs/runtime';
import type {RPackageCheck, RuntimeHost} from '@typerionlabs/runtime';
import {describeMissing} from '@typerionlabs/runtime/r-packages';
import type {RefObject} from 'react';
import {useState} from 'react';

import type {CellProblem} from '#/cellProblems.ts';
import type {CellRow} from '#/state/notebook.ts';
import {useEditorSelector} from '#/state/store.ts';
import type {NotebookMode} from '#/types/chrome.ts';
import {useWorkedCell} from '#/workedCell.ts';

/*
 * Types.
 */

/** An answer holds only while the cell asks about the same names in the same source. */
type RPackageAnswer = {readonly source: string; readonly names: string; readonly answer: RPackageCheck};

/*
 * Constants.
 */

const NO_ANSWERS: ReadonlyMap<string, RPackageAnswer> = new Map();

const NO_PROBLEMS: ReadonlyMap<string, {readonly source: string; readonly problems: readonly CellProblem[]}> =
  new Map();

/*
 * Hooks.
 */

/**
 * Each R cell's package problems, by cell name, for the cells an author has worked in. A package the
 * lock pins is the run's to check, and an index that can't be read shows nothing.
 * @sideEffect Asks the runtime to check packages.
 */
export function useRPackageProblems(
  rows: readonly CellRow[],
  runtime: RefObject<RuntimeHost | undefined>,
  mode: NotebookMode
): ReadonlyMap<string, {readonly source: string; readonly problems: readonly CellProblem[]}> {
  const cells = useEditorSelector(state => state.cells.entities);
  const lock = useEditorSelector(state => state.notebook.lock);
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const rCells = new Set(rows.filter(row => row.cell.language === 'r').map(row => row.cell.name));
  useWorkedCell(mode, cellName => {
    const source = cells[cellName]?.checked?.source;
    if (!rCells.has(cellName) || source === undefined || lock === undefined) {
      return;
    }
    const names = listCheckedNames(source, lock);
    const asked = names.join(' ');
    const previous = answers.get(cellName);
    if (names.length === 0 || (previous?.source === source && previous.names === asked)) {
      return;
    }
    void runtime.current?.checkRPackages(names).then(answer => {
      if (answer.outcome === 'unchecked') {
        return;
      }
      setAnswers(kept => new Map(kept).set(cellName, {source, names: asked, answer}));
    });
  });

  if (lock === undefined) {
    return NO_PROBLEMS;
  }
  return new Map(
    [...answers].flatMap(([cellName, {source, answer}]) => {
      if (!rCells.has(cellName) || cells[cellName]?.checked?.source !== source) {
        return [];
      }
      return [[cellName, {source, problems: computeRPackageProblems({source, lock, answer})}] as const];
    })
  );
}

/*
 * Helpers.
 */

/**
 * The packages to ask about: each the cell names and the lock doesn't pin, once, in the
 * order the cell first names them. Past the most one question holds, only the first are asked, and the
 * run checks the rest.
 */
export function listCheckedNames(
  source: string,
  lock: Pick<Lock, 'packages' | 'resolved'>
): readonly string[] {
  const names = new Set(sortUses(listUnpinnedUses(source, lock)).map(use => use.name));
  return [...names].slice(0, MAX_CHECKED_R_PACKAGES);
}

/**
 * A problem at the first place a cell names each package the index lacks, in the run's own words. A
 * check that read no index says nothing.
 */
export function computeRPackageProblems({
  source,
  lock,
  answer
}: {
  readonly source: string;
  readonly lock: Pick<Lock, 'packages' | 'resolved'>;
  readonly answer: RPackageCheck;
}): readonly CellProblem[] {
  if (answer.outcome !== 'checked') {
    return [];
  }
  const missing = new Set(answer.missing);
  const uses = sortUses(listUnpinnedUses(source, lock));
  return uses
    .filter((use, at) => uses.findIndex(other => other.name === use.name) === at && missing.has(use.name))
    .map(use => placeMissing(source, use));
}

/**
 * The places a cell names a package neither of the lock's tables pins. A pinned one installs at its
 * version without the index, so only the run can say whether it's served.
 */
function listUnpinnedUses(source: string, lock: Pick<Lock, 'packages' | 'resolved'>): readonly RPackageUse[] {
  const pins = {...lock.resolved.cran, ...lock.packages.cran};
  return listRPackageUses(source).filter(use => pins[use.name] === undefined);
}

function sortUses(uses: readonly RPackageUse[]): readonly RPackageUse[] {
  return uses.toSorted((left, right) => left.from - right.from);
}

function placeMissing(source: string, use: RPackageUse): CellProblem {
  const before = source.slice(0, use.from);
  return {
    from: use.from,
    to: use.to,
    line: before.split('\n').length,
    column: use.from - before.lastIndexOf('\n'),
    severity: 'error',
    message: describeMissing(use.name, undefined),
    code: undefined,
    isTypeError: false
  };
}
