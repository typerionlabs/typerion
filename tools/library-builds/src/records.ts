/*
 * Records each library notebook's first render into the library, so an article's first paint holds its
 * cells' values, controls and every frame's height before anything runs. Run it by hand against a served
 * app, with the network, whenever a library notebook or the runtime's frame pages change, with
 * `TYPERION_RECORDS_ORIGIN` naming the app, such as
 * `TYPERION_RECORDS_ORIGIN=http://localhost:5390 bun run records:write`. Names after it, such as
 * `stars`, record only those notebooks. The served app's own runtime build decides each record's
 * identity, so serve the build the records ship with.
 */

import {mkdirSync, rmSync, writeFileSync} from 'node:fs';

import {replayLibraryFeeds} from '@typerionlabs/library/replays';
import {preparePageRecording, recordPage} from '@typerionlabs/run/record';
import type {RecordedPage} from '@typerionlabs/runtime/page-recorder';
import {readRecordedFigure} from '@typerionlabs/runtime/recorded-figures';
import {chromium} from 'playwright-core';
import type {Browser} from 'playwright-core';

import {listNamedNotebooks} from '#/namedNotebooks.ts';

/*
 * Constants.
 */

const RECORDS = new URL('../../../packages/library/src/records/', import.meta.url);

/** The record's frames are measured across every width, so the window is only where the cells run. */
const VIEWPORT = {width: 1280, height: 900};

/** A notebook's cells may wait on Python or R, which load from the network. */
const RUN_MS = 240_000;

/** A whole table's hash, as a manifest's JSON names it. */
const WHOLE_TABLE = /"whole":"([0-9a-f]{64})"/gu;

/** The notebooks named on the command line, or none for every notebook. */
const ONLY_NAMES: readonly string[] = process.argv.slice(2);

/*
 * Script.
 */

const origin = process.env.TYPERION_RECORDS_ORIGIN;
if (origin === undefined || URL.parse(origin) === null) {
  throw new Error(
    '`TYPERION_RECORDS_ORIGIN` must be the origin of a served app, such as http://localhost:5390.'
  );
}
const notebooks = listNamedNotebooks(ONLY_NAMES);
const browser = await chromium.launch({headless: true});
const failures: string[] = [];
try {
  // One notebook that can't be recorded leaves its old record, and the others are still written.
  for (const node of notebooks) {
    const failure = await recordNotebook(browser, node.workspace, node.name).catch((error: unknown) =>
      error instanceof Error ? error.message : String(error)
    );
    if (failure !== undefined) {
      failures.push(failure);
      console.error(failure);
    }
  }
} finally {
  await browser.close();
}
if (failures.length > 0) {
  throw new Error(`${failures.length} notebooks weren't recorded:\n${failures.join('\n')}`);
}

/*
 * Helpers.
 */

/**
 * Records the notebook at `<workspace>/<name>` in a fresh page, and writes its record.
 * @throws When the record misses a cell or a frame's height.
 * @sideEffect Opens a page in `browser`, and writes the record.
 */
async function recordNotebook(browser: Browser, workspace: string, name: string): Promise<undefined> {
  const label = `${workspace}/${name}`;
  const context = await browser.newContext({viewport: VIEWPORT, reducedMotion: 'reduce'});
  try {
    const page = await context.newPage();
    await preparePageRecording(page);
    await replayLibraryFeeds(page);
    await page.goto(new URL(`/${label}`, origin).href);
    const record = await recordPage(page, {runTimeoutMs: RUN_MS});
    checkRecordIsWhole(label, record);
    await writeRecord(label, record);
    console.log(`Wrote ${label}'s record, with ${record.assets.length} files.`);
    return undefined;
  } catch (error) {
    throw new Error(`${label} wasn't recorded: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error
    });
  } finally {
    await context.close();
  }
}

/**
 * @throws When a cell never finished or its frame never loaded, since a record missing a cell or its
 * height would draw it late, under a shift.
 */
function checkRecordIsWhole(label: string, {stuck, unsized}: Awaited<ReturnType<typeof recordPage>>): void {
  if (stuck.length > 0) {
    throw new Error(`${label}'s cells ${stuck.join(', ')} never finished.`);
  }
  if (unsized.length > 0) {
    throw new Error(`${label}'s cells ${unsized.join(', ')} have frames that never loaded to be measured.`);
  }
}

/**
 * Writes the record's manifest into the library, and each file it names in a folder of its own, by
 * kind: a figure is read with the article, and a whole table only on its first query.
 * @sideEffect Replaces the notebook's record and its files.
 */
async function writeRecord(address: string, {manifest, assets}: RecordedPage): Promise<void> {
  const files = new URL(`${address}/`, RECORDS);
  rmSync(files, {recursive: true, force: true});
  const tables = listWholeTables(manifest);
  const images = new Set(
    manifest.cells.flatMap(([, cell]) => [
      cell.viewImage?.hash,
      cell.status === 'finished' ? readFigureImageHash(cell.display) : undefined
    ])
  );
  for (const [hash, json] of assets) {
    const kind = tables.has(hash) ? 'tables' : 'figures';
    mkdirSync(new URL(`${kind}/`, files), {recursive: true});
    writeFileSync(new URL(`${kind}/${hash}.json`, files), json);
    if (images.has(hash)) {
      await writeFigureImage(files, hash, json);
    }
  }
  mkdirSync(new URL('./', new URL(address, RECORDS)), {recursive: true});
  writeFileSync(new URL(`${address}.record.json`, RECORDS), `${JSON.stringify(manifest, undefined, 2)}\n`);
}

/**
 * The hashes of the whole tables `manifest` names. Each is the value of a `whole` key, and a key inside a
 * cell's own text is escaped in the manifest's JSON, so it never reads as one.
 */
function listWholeTables(manifest: RecordedPage['manifest']): ReadonlySet<string> {
  return new Set(Array.from(JSON.stringify(manifest).matchAll(WHOLE_TABLE), match => match[1]!));
}

function readFigureImageHash(
  display: {readonly kind: string; readonly image?: {readonly hash: string}} | undefined
): string | undefined {
  return display?.kind === 'figure' ? display.image?.hash : undefined;
}

/** @sideEffect Writes validated SVG bytes beside their figure JSON. */
async function writeFigureImage(files: URL, hash: string, json: string): Promise<void> {
  const image = await readRecordedFigure(hash, json);
  if (image.kind !== 'svg') {
    throw new Error(`The saved figure image ${hash} is not an SVG.`);
  }
  writeFileSync(new URL(`figures/${hash}.svg`, files), image.markup);
}
