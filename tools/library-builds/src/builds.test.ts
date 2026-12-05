import {existsSync, readFileSync} from 'node:fs';

import {computeRecordingCells} from '@typerionlabs/editor/recording';
import {computeReaderBuildRecording, readReaderBuild} from '@typerionlabs/editor/schemas';
import type {ReaderBuildReading} from '@typerionlabs/editor/schemas';
import {computeTextSha256} from '@typerionlabs/format/hash';
import {LIBRARY_NODES} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';
import {readLibraryRecordedTable} from '@typerionlabs/library/recorded-tables';
import {readLibraryRecord} from '@typerionlabs/library/records';
import {readFramePagesText} from '@typerionlabs/runtime/pages';
import {readRecordedView, RECORDED_DRAWING_WIDTHS} from '@typerionlabs/runtime/recording';
import type {RecordedViewReading, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {describe, expect, test} from 'vite-plus/test';

/*
 * Constants.
 */

const REWRITE = 'Run `bun run builds:write` in tools/library-builds, with the network.';

const RERECORD = 'Run `bun run records:write` against a served app, with the network.';

const NOTEBOOKS = LIBRARY_NODES.filter(node => node.kind === 'notebook');

/** A notebook whose record the checks below change a copy of. */
const SAMPLE = NOTEBOOKS[0]!;

/** Updating this approval requires recapturing and proving the retained native drawings. */
const APPROVED_NATIVE_FRAMES = '316a2f75c87a01a6f2bd353103b086de5eb150b684f45318bcfdb5c5ed547320';

/*
 * Tests.
 */

test.each(NOTEBOOKS)(
  "the library's $workspace/$name has a build that reads against its current text",
  async ({workspace, name}) => {
    const build = await readLibraryBuild(workspace, name).catch((error: unknown) => {
      throw new Error(`${workspace}/${name} has no build. ${REWRITE}`, {cause: error});
    });
    if (build === undefined) {
      throw new Error(`${workspace}/${name} isn't a library notebook the library can read.`);
    }
    const reading = readReaderBuild(build.stored, build.text);
    expect(reading.kind, `${workspace}/${name}'s build is out of date. ${REWRITE}`).toBe('read');
  }
);

test.each(NOTEBOOKS)(
  "the library's $workspace/$name has a record of its current source, with every file it names",
  async ({workspace, name}) => {
    const frames = await checkLibraryRecord(workspace, name, await readLibraryRecord(workspace, name));
    if (frames === 'other') {
      // Its heights still hold each frame's place, and the recorded sizing spec fails once they drift.
      console.warn(`${workspace}/${name}'s record was measured with other frames. ${RERECORD}`);
    }
  }
);

describe('checking a library record against its page', () => {
  test('a record measured with other frames passes, and says so', async () => {
    const record = await readSampleRecord();
    const stored = {...record.stored, frameCssHash: 'c'.repeat(64)};

    await expect(checkLibraryRecord(SAMPLE.workspace, SAMPLE.name, {...record, stored})).resolves.toBe(
      'other'
    );
  });

  test.each([
    {
      name: 'the approved renderer keeps a saved native picture admitted',
      frameCssHash: APPROVED_NATIVE_FRAMES
    },
    {
      name: 'other frames refuse a saved native picture instead of silently losing it',
      frameCssHash: 'c'.repeat(64)
    }
  ])('$name', async ({frameCssHash}) => {
    const record = await readSampleRecord('examples', 'exoplanets');
    const cells = record.stored.cells as readonly (readonly [
      string,
      {
        readonly display?: {readonly native?: Readonly<Record<string, unknown>>};
      }
    ])[];
    const stored = {
      ...record.stored,
      frameCssHash,
      cells: cells.map(([name, cell]) => [
        name,
        cell.display?.native === undefined
          ? cell
          : {
              ...cell,
              display: {
                ...cell.display,
                native: {
                  ...cell.display.native,
                  eligibility: {
                    isEligible: true,
                    verifier: 'drawn-content-v1',
                    widths: [...RECORDED_DRAWING_WIDTHS]
                  }
                }
              }
            }
      ])
    };

    const reading = checkLibraryRecord('examples', 'exoplanets', {...record, stored});
    if (frameCssHash === APPROVED_NATIVE_FRAMES) {
      await expect(reading).resolves.toBe('current');
    } else {
      await expect(reading).rejects.toThrow(/saved pictures.*discoveries.*other frames/);
    }
  });

  test('a record of other source fails', async () => {
    const record = await readSampleRecord();
    const stored = {...record.stored, notebookHash: 'c'.repeat(64)};

    await expect(checkLibraryRecord(SAMPLE.workspace, SAMPLE.name, {...record, stored})).rejects.toThrow(
      /out of date/
    );
  });

  test('a missing record fails', async () => {
    await expect(checkLibraryRecord(SAMPLE.workspace, SAMPLE.name, undefined)).rejects.toThrow(
      /has no record/
    );
  });
});

test.each(NOTEBOOKS)(
  "the library's $workspace/$name has a preview card in each theme and size, as the picture it claims to be",
  ({workspace, name}) => {
    for (const theme of ['light', 'dark']) {
      for (const size of ['', '.narrow']) {
        const card = new URL(
          `../../../packages/library/src/cards/${workspace}/${name}.${theme}${size}.webp`,
          import.meta.url
        );
        const reshoot = `${workspace}/${name} has no ${theme}${size} card. Run \`bun run cards:write\` against a served app.`;
        expect(existsSync(card), reshoot).toBe(true);
        // A WebP file opens with `RIFF`, its size, then `WEBP`.
        expect(readFileSync(card).subarray(8, 12).toString('latin1')).toBe('WEBP');
      }
    }
  }
);

/*
 * Helpers.
 */

/**
 * How a record of `<workspace>/<name>` stands against the library's build of it: the frames it was
 * measured with, once it is of the build's current source and every file it names is there.
 * @throws When there is no record, or it is of other source or misses a file.
 */
async function checkLibraryRecord(
  workspace: string,
  name: string,
  record: Awaited<ReturnType<typeof readLibraryRecord>>
): Promise<RecordedViewReading['frames']> {
  if (record === undefined) {
    throw new Error(`${workspace}/${name} has no record. ${RERECORD}`);
  }
  const {source, text} = await readBuild(workspace, name);
  const recording = await computeReaderBuildRecording(source, text, readFramePagesText());
  const {snapshot, frames} = await readRecordedView(
    record.stored,
    {...recording, ...computeRecordingCells(source)},
    record.readFigure,
    'by-hash'
  ).catch((error: unknown) => {
    throw new Error(`${workspace}/${name}'s record is out of date. ${RERECORD}`, {cause: error});
  });
  const stalePictures = [...snapshot.cells].flatMap(([cellName, cell]) => {
    if (cell.status !== 'finished' || cell.display?.kind !== 'figure') {
      return [];
    }
    const eligibility = cell.display.native?.eligibility;
    return eligibility?.isEligible === false && eligibility.reason === 'drawing-mismatch' ? [cellName] : [];
  });
  if (stalePictures.length > 0) {
    throw new Error(
      `${workspace}/${name}'s saved pictures ${stalePictures.join(', ')} were captured with other frames. ${RERECORD}`
    );
  }
  for (const hash of listWholeTables(snapshot)) {
    const table = await readLibraryRecordedTable(workspace, name, hash);
    expect(table, `${workspace}/${name}'s table ${hash} is missing. ${RERECORD}`).toBeDefined();
    expect(await computeTextSha256(table ?? '')).toBe(hash);
  }
  return frames;
}

/** The sample's record as the library keeps it, its manifest as a plain object to copy. */
async function readSampleRecord(
  workspace = SAMPLE.workspace,
  name = SAMPLE.name
): Promise<{
  readonly stored: Readonly<Record<string, unknown>>;
  readonly readFigure: (hash: string) => Promise<string | undefined>;
}> {
  const record = await readLibraryRecord(workspace, name);
  if (record === undefined) {
    throw new Error(`${workspace}/${name} has no record. ${RERECORD}`);
  }
  return {...record, stored: record.stored as Readonly<Record<string, unknown>>};
}

/** The library's build of `<workspace>/<name>` as a reader reads it, beside the text it was read against. */
async function readBuild(
  workspace: string,
  name: string
): Promise<{readonly source: Extract<ReaderBuildReading, {kind: 'read'}>['source']; readonly text: string}> {
  const build = await readLibraryBuild(workspace, name);
  const reading = build === undefined ? undefined : readReaderBuild(build.stored, build.text);
  if (build === undefined || reading?.kind !== 'read') {
    throw new Error(`${workspace}/${name} has no build to record. ${REWRITE}`);
  }
  return {source: reading.source, text: build.text};
}

/** The hashes of the whole tables a record keeps. */
function listWholeTables(snapshot: RecordedViewSnapshot): readonly string[] {
  return [...snapshot.cells.values()].flatMap(cell => {
    if (cell.status !== 'finished' || cell.display?.kind !== 'table' || cell.display.whole === undefined) {
      return [];
    }
    return [cell.display.whole];
  });
}
