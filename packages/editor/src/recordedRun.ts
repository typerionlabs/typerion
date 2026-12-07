/*
 * What a reader shows from a record of its notebook's first render, before any runtime exists: each
 * recorded cell as the run that recorded it left it. A live result replaces a cell's the moment it runs.
 */

import {reviveRecordedControls, reviveRecordedDisplay} from '@typerionlabs/runtime';
import type {RecordedCellSnapshot, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';

import {IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun, NotebookRun, RunSources} from '#/runStates.ts';

/*
 * Constants.
 */

/**
 * How many saved pictures, in page order, load with the page: enough to fill a first screen at any
 * width. Each later one loads only as a reader nears it, so a long page's pictures never compete with
 * its first view.
 */
const EAGER_PICTURES = 4;

/*
 * Helpers.
 */

/**
 * The run a reader starts from when it holds `record`, or `undefined` with no record, or with one it
 * can't draw: the page then runs live, as an unrecorded page does, rather than failing to show. A
 * record that defers its figures needs a host whose `figureFiles` are `readable`.
 * @sideEffect Logs why a record couldn't be drawn.
 */
export function readRecordedRun<Recorded extends Pick<RecordedViewSnapshot, 'cells'>>(
  record: Recorded | undefined,
  sources: RunSources,
  figureFiles: 'readable' | 'unreadable',
  imageURL?: (hash: string) => string | undefined
): NotebookRun | undefined {
  if (record === undefined) {
    return undefined;
  }
  try {
    checkCanDrawFigures(record, figureFiles);
    return computeRecordedRun(record, sources, imageURL);
  } catch (error) {
    console.error("This page's record can't be drawn, so its cells run live.", error);
    return undefined;
  }
}

/**
 * `sources` names each text cell's expressions, which its recorded values fill in order. The record
 * must be this exact source's: its caller checks.
 */
function computeRecordedRun(
  record: Pick<RecordedViewSnapshot, 'cells'>,
  sources: RunSources,
  imageURL: ((hash: string) => string | undefined) | undefined
): NotebookRun {
  const pictured = [...record.cells].flatMap(([cellName, snapshot]) =>
    checkHasSavedPicture(snapshot) ? [cellName] : []
  );
  const later = new Set(pictured.slice(EAGER_PICTURES));
  const cells = new Map<string, CellRun>();
  for (const [cellName, snapshot] of record.cells) {
    const loading = later.has(cellName) ? 'lazy' : 'eager';
    cells.set(cellName, computeRecordedCell(snapshot, sources.get(cellName), imageURL, loading));
  }
  return {...NO_RUN, cells};
}

function computeRecordedCell(
  snapshot: RecordedCellSnapshot,
  textSource: CellRun['textSource'],
  imageURL: ((hash: string) => string | undefined) | undefined,
  imageLoading: 'eager' | 'lazy'
): CellRun {
  const shared: CellRun = {
    ...IDLE_RUN,
    status: snapshot.status,
    logs: snapshot.logs,
    omittedLogs: snapshot.omittedLogs,
    textSource,
    text: computeRecordedText(snapshot, textSource),
    legend: snapshot.legend ?? IDLE_RUN.legend,
    caption: snapshot.caption,
    readout: snapshot.readout,
    sizing: snapshot.sizing,
    // A view's picture is never native, so one without its widths is from before captures named them.
    viewImage:
      snapshot.viewImage?.widths === undefined
        ? undefined
        : {
            url: requireImageURL(snapshot.viewImage.hash, imageURL),
            description: snapshot.viewImage.description,
            widths: snapshot.viewImage.widths,
            heights: snapshot.viewImage.heights
          }
  };
  if (snapshot.status === 'finished') {
    return {
      ...shared,
      hasRecordedResult: true,
      exports: [...snapshot.exports],
      controls: reviveRecordedControls(snapshot.controls),
      display: computeRecordedCellDisplay(snapshot.display, imageURL, imageLoading)
    };
  }
  if (snapshot.status === 'failed') {
    return {
      ...shared,
      error: snapshot.error,
      controls: reviveRecordedControls(snapshot.controls ?? []),
      waitingForFile: snapshot.waitingForFile
    };
  }
  return shared;
}

function computeRecordedCellDisplay(
  display: Extract<RecordedCellSnapshot, {status: 'finished'}>['display'],
  imageURL: ((hash: string) => string | undefined) | undefined,
  imageLoading: 'eager' | 'lazy'
): CellRun['display'] {
  if (display === undefined) {
    return undefined;
  }
  if (display.kind !== 'figure' || display.image === undefined || !checkHasShownPicture(display)) {
    return reviveRecordedDisplay(display, undefined);
  }
  const shown = reviveRecordedDisplay(display, requireImageURL(display.image.hash, imageURL));
  return shown.kind === 'figure' ? {...shown, imageLoading} : shown;
}

function checkHasSavedPicture(snapshot: RecordedCellSnapshot): boolean {
  return (
    snapshot.status === 'finished' &&
    snapshot.display?.kind === 'figure' &&
    checkHasShownPicture(snapshot.display)
  );
}

/**
 * Whether a figure's saved picture shows. One that isn't native and has no capture widths was recorded
 * before records named them, and squeezes or stretches in any box but the one it was taken at. Its readers
 * see the pending form until the live drawing instead.
 */
function checkHasShownPicture(display: {
  readonly image?: {readonly widths?: readonly number[]};
  readonly native?: unknown;
}): boolean {
  return display.image !== undefined && (display.native !== undefined || display.image.widths !== undefined);
}

function requireImageURL(hash: string, imageURL: ((hash: string) => string | undefined) | undefined): string {
  const url = imageURL?.(hash);
  if (url === undefined) {
    throw new Error('A saved figure needs a readable image URL.');
  }
  return url;
}

/** A text cell's recorded values beside the expressions they answer, or none when either is missing. */
function computeRecordedText(
  snapshot: RecordedCellSnapshot,
  textSource: CellRun['textSource']
): CellRun['text'] {
  if (snapshot.text === undefined || textSource === undefined) {
    return undefined;
  }
  return {expressions: textSource.expressions, values: snapshot.text};
}

function checkCanDrawFigures(
  record: Pick<RecordedViewSnapshot, 'cells'>,
  figureFiles: 'readable' | 'unreadable'
): void {
  if (figureFiles === 'readable') {
    return;
  }
  for (const cell of record.cells.values()) {
    if (cell.status === 'finished' && cell.display?.kind === 'figure') {
      throw new Error('The record defers its figures, and its host reads no figure files.');
    }
  }
}
