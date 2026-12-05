import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {NotebookReader} from '@typerionlabs/editor/reader';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {computeRecordingCells} from '@typerionlabs/editor/recording';
import {readNotebookFile} from '@typerionlabs/format';
import type {RecordedPage} from '@typerionlabs/runtime/page-recorder';
import {readRecordedFigure} from '@typerionlabs/runtime/recorded-figures';
import {readRecordedView} from '@typerionlabs/runtime/recording';
import {createRoot} from 'react-dom/client';
import type {Root} from 'react-dom/client';
import {renderToString} from 'react-dom/server';

/*
 * Types.
 */

export type RecordingWindow = Window & {
  readonly recordingFixture: {readonly restore: (record: RecordedPage) => Promise<string>};
  readonly mountRecording: (text: string, sandboxOrigin: string, record?: RecordedPage) => Promise<void>;
};

/*
 * Script.
 */

Object.assign(window, {mountRecording});

/*
 * Helpers.
 */

/** @sideEffect Mounts a real recorder-driven reader and exposes its recorded replay. */
async function mountRecording(text: string, sandboxOrigin: string, record?: RecordedPage): Promise<void> {
  const parsed = readNotebookFile(text);
  if (parsed.notebook === undefined) {
    throw new Error(JSON.stringify(parsed.problems));
  }
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  const source = await (async () => {
    try {
      const checked = await checker.check(parsed.notebook);
      if (checked.kind !== 'checked' || checked.result.problems.length > 0) {
        throw new Error(JSON.stringify(checked));
      }
      return await prepareNotebookReader({
        notebook: parsed.notebook,
        build: checked.result,
        idPrefix: 'recording-fixture'
      });
    } finally {
      checker.dispose();
    }
  })();
  const identity = {
    notebookHash: 'a'.repeat(64),
    frameCssHash: 'b'.repeat(64),
    ...computeRecordingCells(source)
  };
  const container = document.getElementById('reader');
  if (container === null) {
    throw new Error('The recording fixture has no reader container.');
  }
  let root: Root | undefined;
  const fixture: RecordingWindow['recordingFixture'] = {
    restore: async record => {
      root?.unmount();
      const assets = new Map(record.assets);
      const {snapshot} = await readRecordedView(
        record.manifest,
        identity,
        async hash => assets.get(hash),
        'by-hash'
      );
      const images = new Map<string, string>();
      for (const [, cell] of record.manifest.cells) {
        if (cell.status !== 'finished') {
          continue;
        }
        const image = await readPictureURL(cell.display, assets);
        if (image !== undefined) {
          images.set(...image);
        }
      }
      const reader = (
        <NotebookReader
          source={source}
          sandboxOrigin={sandboxOrigin}
          record={snapshot}
          readRecordedFigure={async hash => assets.get(hash)}
          readRecordedTable={async hash => assets.get(hash)}
          recordedFigureImageURL={hash => images.get(hash)}
        />
      );
      const html = renderToString(reader);
      root = createRoot(container);
      root.render(reader);
      return html;
    }
  };
  Object.assign(window, {recordingFixture: fixture});
  if (record === undefined) {
    root = createRoot(container);
    root.render(
      <NotebookReader source={source} sandboxOrigin={sandboxOrigin} recordingIdentity={identity} />
    );
  } else {
    await fixture.restore(record);
  }
}

async function readPictureURL(
  display: {readonly kind: string; readonly image?: {readonly hash: string}} | undefined,
  assets: ReadonlyMap<string, string>
): Promise<readonly [string, string] | undefined> {
  if (display?.kind !== 'figure' || display.image === undefined) {
    return undefined;
  }
  const hash = display.image.hash;
  return [hash, await readSvgImageURL(hash, assets)];
}

async function readSvgImageURL(hash: string, assets: ReadonlyMap<string, string>): Promise<string> {
  const drawing = await readRecordedFigure(hash, assets.get(hash)!);
  if (drawing.kind !== 'svg') {
    throw new Error('The saved picture is not an SVG.');
  }
  return `data:image/svg+xml,${encodeURIComponent(drawing.markup)}`;
}
