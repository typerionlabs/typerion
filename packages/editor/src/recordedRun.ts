/*
 * What a reader shows from a record of its notebook's first render, before any runtime exists: each
 * recorded cell as the run that recorded it left it. A live result replaces a cell's the moment it runs.
 */

import {reviveRecordedControls, reviveRecordedDisplay} from '@typerionlabs/runtime';
import type {RecordedCellSnapshot, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';

import {IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun, NotebookRun, RunSources} from '#/runStates.ts';

/*
 * Helpers.
 */

/**
 * The run a reader starts from when it holds `record`, or `undefined` with no record, or with one it
 * can't draw: the page then runs live, as an unrecorded page does, rather than failing to show. A
 * record that defers its figures needs a host whose `figureFiles` are `readable`.
 * @sideEffect Logs why a record couldn't be drawn.
 */
export function readRecordedRun(
  record: RecordedViewSnapshot | undefined,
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
  record: RecordedViewSnapshot,
  sources: RunSources,
  imageURL: ((hash: string) => string | undefined) | undefined
): NotebookRun {
  const cells = new Map<string, CellRun>();
  for (const [cellName, snapshot] of record.cells) {
    cells.set(cellName, computeRecordedCell(snapshot, sources.get(cellName), imageURL));
  }
  return {...NO_RUN, cells};
}

function computeRecordedCell(
  snapshot: RecordedCellSnapshot,
  textSource: CellRun['textSource'],
  imageURL: ((hash: string) => string | undefined) | undefined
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
    viewImage:
      snapshot.viewImage === undefined
        ? undefined
        : {
            url: requireImageURL(snapshot.viewImage.hash, imageURL),
            description: snapshot.viewImage.description
          }
  };
  if (snapshot.status === 'finished') {
    return {
      ...shared,
      hasRecordedResult: true,
      exports: [...snapshot.exports],
      controls: reviveRecordedControls(snapshot.controls),
      display: computeRecordedCellDisplay(snapshot.display, imageURL)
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
  imageURL: ((hash: string) => string | undefined) | undefined
): CellRun['display'] {
  if (display === undefined) {
    return undefined;
  }
  const image = display.kind === 'figure' ? display.image : undefined;
  const url = image === undefined ? undefined : requireImageURL(image.hash, imageURL);
  return reviveRecordedDisplay(display, url);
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

function checkCanDrawFigures(record: RecordedViewSnapshot, figureFiles: 'readable' | 'unreadable'): void {
  if (figureFiles === 'readable') {
    return;
  }
  for (const cell of record.cells.values()) {
    if (cell.status === 'finished' && cell.display?.kind === 'figure') {
      throw new Error('The record defers its figures, and its host reads no figure files.');
    }
  }
}
