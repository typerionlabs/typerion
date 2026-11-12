/*
 * A line under a cell's output, telling its author what the cell's packages cost a reader to download,
 * when that is a lot.
 */

import {listRPackages} from '@typerionlabs/runtime/r-packages';
import {formatFileSize} from '@typerionlabs/ui/fileSize';

import type {PackageCost} from '#/runStates.ts';
import type {NotebookMode} from '#/types/chrome.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** A download this large is worth an author's thought: seconds or more on a phone's connection. */
const HEAVY_PACKAGE_BYTES = 5_000_000;

/*
 * Components.
 */

export function PackageCostNote({cost}: {readonly cost: PackageCost | undefined}) {
  if (cost === undefined || cost.bytes < HEAVY_PACKAGE_BYTES) {
    return null;
  }
  const {packages} = cost;
  return (
    <p className={note}>
      {packages.map((name, index) => (
        <span key={name}>
          {index > 0 && (index === packages.length - 1 ? ' and ' : ', ')}
          <code className={packageName}>{name}</code>
        </span>
      ))}{' '}
      {packages.length === 1 ? 'adds' : 'add'} {formatFileSize(cost.bytes)} the first time a reader runs this
      cell.
    </p>
  );
}

/*
 * Styles.
 */

const note = css({fontSize: 'note', color: 'text.muted', overflowWrap: 'break-word'});

const packageName = css({fontFamily: 'code'});

/*
 * Helpers.
 */

/**
 * The cost an author is shown: only while editing, and only while the cell still names every package that
 * brought it, so a removed package's note goes.
 */
export function readShownPackageCost(
  mode: NotebookMode,
  source: string,
  cost: PackageCost | undefined
): PackageCost | undefined {
  if (mode !== 'edit' || cost === undefined) {
    return undefined;
  }
  const named = new Set(listRPackages(source));
  return cost.packages.every(name => named.has(name)) ? cost : undefined;
}
