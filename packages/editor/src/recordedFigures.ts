/*
 * The drawings of a record's figures, which a page leaves in their files and loads as each figure nears
 * the screen. A drawing is checked against its hash and the figure schema before any frame shows it.
 */

import {reviveRecordedDisplay} from '@typerionlabs/runtime';
import type {FigureValue} from '@typerionlabs/runtime';

/*
 * Types.
 */

/** Reads a record's figure file by its hash, wherever the host keeps its records. */
export type ReadRecordedFigure = (hash: string) => Promise<string | undefined>;

/** The figure a record's file holds, or `undefined` when it can't be had, which its live run then draws. */
export type LoadRecordedFigure = (hash: string) => Promise<FigureValue | undefined>;

/*
 * Helpers.
 */

/** Caches one load per hash, including a failed read, so neighboring frames share it. */
export function createRecordedFigureLoader(readRecordedFigureFile: ReadRecordedFigure): LoadRecordedFigure {
  const loads = new Map<string, Promise<FigureValue | undefined>>();
  return hash => {
    const load = loads.get(hash) ?? loadFigure(hash, readRecordedFigureFile);
    loads.set(hash, load);
    return load;
  };
}

/**
 * The figure `hash` names, or `undefined` when it can't be read, checked or parsed.
 * @sideEffect Reads the host's file, and logs why a figure can't be had.
 */
async function loadFigure(
  hash: string,
  readRecordedFigureFile: ReadRecordedFigure
): Promise<FigureValue | undefined> {
  try {
    const json = await readRecordedFigureFile(hash);
    if (json === undefined) {
      throw new Error(`Missing recorded figure ${hash}.`);
    }
    // A saved picture paints without decoding figure JSON, so keep the decoder behind the drawing request.
    const {readRecordedFigure} = await import('@typerionlabs/runtime/recorded-figures');
    return reviveRecordedDisplay(await readRecordedFigure(hash, json));
  } catch (error) {
    console.error("A recorded figure couldn't be read.", error);
    return undefined;
  }
}
