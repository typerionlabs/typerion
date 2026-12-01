/*
 * The reader island's test host page: a page of its own whose tree renders on a timer and on a press
 * that has nothing to do with the notebook, with the island inside it. Its document loads only this
 * module, so the reader's code reaches the page only as the island starts.
 */

import type {NotebookReaderSource} from '@typerionlabs/editor/reader';
import {ReaderIsland} from '@typerionlabs/editor/reader-island';
import type {ReaderIslandReader} from '@typerionlabs/editor/reader-island';
import type {RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {useEffect, useState} from 'react';
import {hydrateRoot} from 'react-dom/client';

/*
 * Types.
 */

/** What the host's server hands its page beside the markup, as plain JSON. */
export type IslandData = {
  readonly html: string;
  readonly source: NotebookReaderSource;
  readonly sandboxOrigin: string;
  /** Where the record's files are served, by hash, as a host serves a published page's. */
  readonly filesPath: string;
  readonly record: Omit<RecordedViewSnapshot, 'cells'> & {
    readonly cells: readonly (readonly [string, unknown])[];
  };
};

type HostWindow = Window & {hostPage?: {readonly renders: number; readonly isPressed: boolean}};

/*
 * Constants.
 */

export const ISLAND_ID = 'notebook';

export const ISLAND_DATA_ID = 'island-data';

/** Often enough that a host render lands beside every step of the island's start. */
const RENDER_INTERVAL_MS = 50;

/*
 * Components.
 */

/**
 * A page that renders again and again around its island. Neither its count nor its press changes any
 * box, so a shift on the page can only be the island's.
 */
export function HostPage({
  island
}: {
  readonly island: {readonly html: string; readonly reader: ReaderIslandReader};
}) {
  const [renders, setRenders] = useState(0);
  const [isPressed, setIsPressed] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setRenders(count => count + 1), RENDER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    (window as HostWindow).hostPage = {renders, isPressed};
  }, [renders, isPressed]);
  return (
    <main data-host-renders={renders}>
      <button type="button" aria-pressed={isPressed} onClick={() => setIsPressed(current => !current)}>
        Unrelated
      </button>
      <ReaderIsland id={ISLAND_ID} html={island.html} reader={island.reader} />
    </main>
  );
}

/*
 * Helpers.
 */

/** @sideEffect Hydrates the host page from its document's markup and data. */
export function hydrateHostPage(): void {
  const host = document.getElementById('host');
  const data = document.getElementById(ISLAND_DATA_ID)?.textContent;
  if (host === null || typeof data !== 'string') {
    throw new Error('The host page has no markup or data to hydrate.');
  }
  const island = JSON.parse(data) as IslandData;
  hydrateRoot(host, <HostPage island={{html: island.html, reader: createIslandReader(island)}} />);
}

/** The island's reader props from the host's data, as both its server and its page build them. */
export function createIslandReader(data: IslandData): ReaderIslandReader {
  const record = {...data.record, cells: new Map(data.record.cells)} as RecordedViewSnapshot;
  return {
    source: data.source,
    sandboxOrigin: data.sandboxOrigin,
    record,
    readRecordedFigure: hash => readRecordFile(data.filesPath, hash),
    readRecordedTable: hash => readRecordFile(data.filesPath, hash),
    recordedFigureImageURL: hash => `${data.filesPath}${hash}.svg`
  };
}

/** @sideEffect Fetches one of the record's files. */
async function readRecordFile(filesPath: string, hash: string): Promise<string | undefined> {
  const answer = await fetch(`${filesPath}${hash}`).catch(() => undefined);
  return answer?.ok === true ? answer.text() : undefined;
}
