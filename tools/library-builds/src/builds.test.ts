import {existsSync, readFileSync} from 'node:fs';

import {computeReaderBuildRecording, readReaderBuild} from '@typerionlabs/editor/schemas';
import type {ReaderBuildReading} from '@typerionlabs/editor/schemas';
import {computeTextSha256} from '@typerionlabs/format/hash';
import {LIBRARY_NODES} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';
import {readLibraryRecordedTable} from '@typerionlabs/library/recorded-tables';
import {readLibraryRecord} from '@typerionlabs/library/records';
import {readFramePagesText} from '@typerionlabs/runtime/pages';
import {readRecordedView} from '@typerionlabs/runtime/recording';
import type {RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {expect, test} from 'vite-plus/test';

/*
 * Constants.
 */

const REWRITE = 'Run `bun run builds:write` in tools/library-builds, with the network.';

const RERECORD = 'Run `bun run records:write` against a served app, with the network.';

/*
 * Tests.
 */

test.each(LIBRARY_NODES.filter(node => node.kind === 'notebook'))(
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

test.each(LIBRARY_NODES.filter(node => node.kind === 'notebook'))(
  "the library's $workspace/$name has a record of its current page, with every file it names",
  async ({workspace, name}) => {
    const {source, text} = await readBuild(workspace, name);
    const record = await readLibraryRecord(workspace, name);
    if (record === undefined) {
      throw new Error(`${workspace}/${name} has no record. ${RERECORD}`);
    }
    const recording = await computeReaderBuildRecording(source, text, readFramePagesText());
    const cellNames = new Set(source.page.cells.map(cell => cell.name));
    // A page shows a record only of its exact source and frames, so a stale one would ship unseen.
    const snapshot = await readRecordedView(
      record.stored,
      {...recording, cellNames},
      record.readFigure
    ).catch((error: unknown) => {
      throw new Error(`${workspace}/${name}'s record is out of date. ${RERECORD}`, {cause: error});
    });
    for (const hash of listWholeTables(snapshot)) {
      const table = await readLibraryRecordedTable(workspace, name, hash);
      expect(table, `${workspace}/${name}'s table ${hash} is missing. ${RERECORD}`).toBeDefined();
      expect(await computeTextSha256(table ?? '')).toBe(hash);
    }
  }
);

test.each(LIBRARY_NODES.filter(node => node.kind === 'notebook'))(
  "the library's $workspace/$name has a preview card in each theme, as the picture it claims to be",
  ({workspace, name}) => {
    for (const theme of ['light', 'dark']) {
      const card = new URL(
        `../../../packages/library/src/cards/${workspace}/${name}.${theme}.webp`,
        import.meta.url
      );
      const reshoot = `${workspace}/${name} has no ${theme} card. Run \`bun run cards:write\` against a served app.`;
      expect(existsSync(card), reshoot).toBe(true);
      // A WebP file opens with `RIFF`, its size, then `WEBP`.
      expect(readFileSync(card).subarray(8, 12).toString('latin1')).toBe('WEBP');
    }
  }
);

/*
 * Helpers.
 */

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
