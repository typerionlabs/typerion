/*
 * The server's side of the reader island's test page, run in a browser page of the dev server: it
 * prepares a notebook, renders it for a recorder, and paints the island and its host page from the
 * record, as a host's server would.
 */

import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {NotebookReader} from '@typerionlabs/editor/reader';
import type {NotebookReaderSource} from '@typerionlabs/editor/reader';
import {paintReaderIsland} from '@typerionlabs/editor/reader-island/paint';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {computeRecordingCells} from '@typerionlabs/editor/recording';
import {readNotebookFile} from '@typerionlabs/format';
import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {RecordedPage} from '@typerionlabs/runtime/page-recorder';
import {readRecordedView} from '@typerionlabs/runtime/recording';
import type {RecordedViewIdentity} from '@typerionlabs/runtime/recording';
import {EARLY_INPUT_SCRIPT, FONT_PRELOADS, LOCALE_PENDING_SCRIPT, THEME_SCRIPT} from '@typerionlabs/ui';
import {createRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';

import {createIslandReader, HostPage, ISLAND_DATA_ID, ISLAND_ID} from './readerIslandHost.fixture.tsx';
import type {IslandData} from './readerIslandHost.fixture.tsx';

/*
 * Types.
 */

/** What the page's window offers the spec. */
type PaintWindow = Window & {
  islandPaint?: {
    readonly record: (notebookText: string, sandboxOrigin: string) => Promise<void>;
    readonly paint: (
      recorded: RecordedPage,
      filesPath: string
    ) => Promise<{readonly document: string; readonly html: string}>;
  };
};

/*
 * Constants.
 */

/** Any hashes do, since the record is read back by the identity it was made with. */
const IDENTITY_HASHES = {notebookHash: 'a'.repeat(64), frameCssHash: 'b'.repeat(64)};

/** Where the host page's module is served, which its document loads and nothing else imports. */
const HOST_MODULE = new URL('./readerIslandHost.fixture.tsx', import.meta.url).pathname;

/** Vite's React plugin needs this before any module it transformed runs. */
const REACT_REFRESH_PREAMBLE = [
  "import RefreshRuntime from '/@react-refresh';",
  'RefreshRuntime.injectIntoGlobalHook(window);',
  'window.$RefreshReg$ = () => {};',
  'window.$RefreshSig$ = () => type => type;',
  'window.__vite_plugin_react_preamble_installed__ = true;'
].join('\n');

/*
 * Script.
 */

const recording: {
  source: NotebookReaderSource | undefined;
  identity: RecordedViewIdentity | undefined;
  sandboxOrigin: string;
} = {source: undefined, identity: undefined, sandboxOrigin: ''};

(window as PaintWindow).islandPaint = {
  record: async (notebookText, sandboxOrigin) => {
    const source = await prepare(notebookText);
    const identity = {...IDENTITY_HASHES, ...computeRecordingCells(source)};
    recording.source = source;
    recording.identity = identity;
    recording.sandboxOrigin = sandboxOrigin;
    Object.assign(window, {[PAGE_RECORDER]: {}});
    const container = document.createElement('div');
    document.body.append(container);
    createRoot(container).render(
      <NotebookReader source={source} sandboxOrigin={sandboxOrigin} recordingIdentity={identity} />
    );
  },
  paint: async (recorded, filesPath) => {
    const {source, identity, sandboxOrigin} = recording;
    if (source === undefined || identity === undefined) {
      throw new Error('The island page was painted before its notebook was recorded.');
    }
    const assets = new Map(recorded.assets);
    const {snapshot} = await readRecordedView(
      recorded.manifest,
      identity,
      async hash => assets.get(hash),
      'by-hash'
    );
    const data: IslandData = {
      source,
      sandboxOrigin,
      filesPath,
      record: {...snapshot, cells: [...snapshot.cells]}
    };
    const reader = createIslandReader(data);
    const html = await paintReaderIsland(ISLAND_ID, reader);
    const host = renderToString(<HostPage island={{html, reader}} />);
    return {document: writeDocument(host, data), html};
  }
};

/*
 * Helpers.
 */

/** @sideEffect Checks the notebook with the browser's checker. */
async function prepare(notebookText: string): Promise<NotebookReaderSource> {
  const {notebook, problems} = readNotebookFile(notebookText);
  if (notebook === undefined) {
    throw new Error(`The island's notebook did not parse: ${JSON.stringify(problems)}`);
  }
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  try {
    const outcome = await checker.check(notebook);
    if (outcome.kind !== 'checked') {
      throw new Error(outcome.message);
    }
    return await prepareNotebookReader({notebook, build: outcome.result, idPrefix: 'island'});
  } finally {
    checker.dispose();
  }
}

/** The host page's whole document, as its server sends it: head scripts, styles, markup and data. */
function writeDocument(host: string, data: IslandData): string {
  // `<` can't close the data's script while it's escaped.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Reader island</title>',
    '<link rel="stylesheet" href="/src/index.css">',
    // As every app's root does. Without it the faces swap in once loaded, over fallbacks whose widths
    // differ where Arial isn't installed, and move the text after a live value.
    ...FONT_PRELOADS.map(
      href => `<link rel="preload" as="font" type="font/woff2" crossorigin="anonymous" href="${href}">`
    ),
    `<script>${THEME_SCRIPT}</script>`,
    `<script>${EARLY_INPUT_SCRIPT}</script>`,
    `<script>${LOCALE_PENDING_SCRIPT}</script>`,
    `<script type="module">${REACT_REFRESH_PREAMBLE}</script>`,
    `<script type="module">import {hydrateHostPage} from ${JSON.stringify(HOST_MODULE)}; hydrateHostPage();</script>`,
    '</head>',
    '<body>',
    `<div id="host">${host}</div>`,
    `<script type="application/json" id="${ISLAND_DATA_ID}">${json}</script>`,
    '</body>',
    '</html>'
  ].join('\n');
}
