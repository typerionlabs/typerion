import type {Notebook} from '@typerionlabs/format';
import {isDataCell} from '@typerionlabs/format/languages';
import {createContext} from 'react';

/*
 * Types.
 */

/** How the host refuses the open draft's text for its size, and the one Data cell that says so. */
export type SizeRefusal = {readonly message: string; readonly cellName: string};

/*
 * Constants.
 */

/** The open draft's size refusal, or `undefined` while its text fits or it has no Data cell. */
export const SizeRefusalContext = createContext<SizeRefusal | undefined>(undefined);

const encoder = new TextEncoder();

/*
 * Helpers.
 */

/**
 * The Data cell whose source takes the largest share of the notebook's text, the first in reading order
 * on a tie, since that cell is where moving data out saves the most.
 */
export function findLargestDataCell(notebook: Notebook): string | undefined {
  let largest: {readonly cellName: string; readonly bytes: number} | undefined;
  for (const cell of notebook.cells) {
    if (!isDataCell(cell)) {
      continue;
    }
    const bytes = encoder.encode(cell.source).byteLength;
    if (largest === undefined || bytes > largest.bytes) {
      largest = {cellName: cell.name, bytes};
    }
  }
  return largest?.cellName;
}
