/*
 * Shoots each library notebook's preview card into the library, in each theme, for a front page to show
 * above the notebook's title. Run it by hand against a served app, with the network, whenever a library
 * notebook's opening figure changes, with `TYPERION_CARDS_ORIGIN` naming the app, such as
 * `TYPERION_CARDS_ORIGIN=http://localhost:5390 bun run cards:write`. Names after it, such as `stars`,
 * shoot only those notebooks. The library keeps the cards it writes.
 */

import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';

import {readNotebookFile} from '@typerionlabs/format';
import {readLibraryNotebook} from '@typerionlabs/library';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';
import {findPageCardOpening, shootPageCard} from '@typerionlabs/run/card';
import type {PageCard} from '@typerionlabs/run/card';
import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import {RUNTIME_CHANNEL} from '@typerionlabs/runtime/schemas';
import {chromium} from 'playwright-core';
import type {Locator, Page} from 'playwright-core';

import {listNamedNotebooks} from '#/namedNotebooks.ts';

/*
 * Constants.
 */

const CARDS = new URL('../../../packages/library/src/cards/', import.meta.url);

const THEMES = ['light', 'dark'] as const;

/** Wide enough that an article lays out at its reading measure, as a desktop reader sees it. */
const VIEWPORT = {width: 1200, height: 900};

/** Short figures enlarge beyond twice their CSS size when their ink fills a card. */
const CAPTURE_SCALE = 4;

const CARD_SIZES = [
  {suffix: '', width: 1200, height: 630},
  {suffix: '.narrow', width: 640, height: 336}
] as const;

/** Offline assets can spend more time compressing without changing their pixels. */
const LOSSLESS_WEBP_METHOD = '6';
const MAX_CARD_BYTES = 1200 * 630 * 4;

/** A first figure may wait on Python or R, which load from the network. */
const FIGURE_MS = 180_000;

/** A notebook with no opening figure falls back to its heading after this bound. */
const OPENING_WAIT_MS = 10_000;

/** The notebooks named on the command line, or none for every notebook. */
const ONLY_NAMES: readonly string[] = process.argv.slice(2);

const OPENING_FIGURES = 'li[data-reader-section] :is([data-output-card], .diagram, .katex-display)';

const VIEW_TITLE_PREFIX = 'View of cell ';
const FINISHED_CELLS = '__typerionCoverFinishedCells';

/*
 * Script.
 */

const origin = process.env.TYPERION_CARDS_ORIGIN;
if (origin === undefined || URL.parse(origin) === null) {
  throw new Error(
    '`TYPERION_CARDS_ORIGIN` must be the origin of a served app, such as http://localhost:5390.'
  );
}
// A card previews a notebook. A set of constants has no figure to open with.
const notebooks = listNamedNotebooks(ONLY_NAMES);
// Cross-origin figure frames otherwise rasterize at 1x, ignoring the context's device scale.
const browser = await chromium.launch({
  headless: true,
  args: [`--force-device-scale-factor=${CAPTURE_SCALE}`]
});
try {
  for (const node of notebooks) {
    const snapshot = await readLibraryNotebook(node.workspace, node.name);
    const notebook = snapshot === undefined ? undefined : readNotebookFile(snapshot.source).notebook;
    if (notebook === undefined) {
      throw new Error(`${node.workspace}/${node.name} isn't a readable notebook.`);
    }
    const framing: {value?: PageCard['framing']} = {};
    for (const theme of THEMES) {
      const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: CAPTURE_SCALE,
        colorScheme: theme,
        reducedMotion: 'reduce'
      });
      const page = await context.newPage();
      await page.addInitScript(
        ({channel, key, recorder}) => {
          if (window.top !== window) {
            return;
          }
          const finished = new Set<string>();
          Object.assign(window, {[key]: finished, [recorder]: {}});
          const rememberFinished = (message: {channel: string; event?: {type: string; name: string}}) => {
            if (message.channel === channel && message.event?.type === 'cell-finished') {
              finished.add(message.event.name);
            }
          };
          window.addEventListener('message', event => {
            const runtime = document.querySelector<HTMLIFrameElement>('iframe[title="Notebook runtime"]');
            if (!event.isTrusted || event.source !== runtime?.contentWindow) {
              return;
            }
            rememberFinished(event.data);
          });
        },
        {channel: RUNTIME_CHANNEL, key: FINISHED_CELLS, recorder: PAGE_RECORDER}
      );
      await replayLibraryFeeds(page);
      await page.goto(new URL(`/${node.workspace}/${node.name}`, origin).href);
      await waitForOpening(page, notebook.preview);
      const card = await shootPageCard(page, {previewCell: notebook.preview, framing: framing.value});
      if (card === undefined) {
        throw new Error(`${node.workspace}/${node.name} shows nothing a card could open with.`);
      }
      framing.value ??= card.framing;
      mkdirSync(new URL(`${node.workspace}/`, CARDS), {recursive: true});
      const png = Buffer.from(card.png, 'base64');
      for (const {suffix, width, height} of CARD_SIZES) {
        const webp = execFileSync(
          'cwebp',
          [
            '-quiet',
            '-lossless',
            '-m',
            LOSSLESS_WEBP_METHOD,
            '-resize',
            String(width),
            String(height),
            '-o',
            '-',
            '--',
            '-'
          ],
          {input: png, maxBuffer: MAX_CARD_BYTES}
        );
        writeFileSync(new URL(`${node.workspace}/${node.name}.${theme}${suffix}.webp`, CARDS), webp);
      }
      console.log(`Wrote ${node.workspace}/${node.name}'s ${theme} card.`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

/*
 * Helpers.
 */

/**
 * Reaches the chosen output before waiting for it, since a recorded figure loads only near the screen.
 * @sideEffect Waits on the page.
 */
async function waitForOpening(page: Page, previewCell: string | undefined): Promise<void> {
  await page.getByRole('heading', {level: 1}).waitFor();
  const selector =
    previewCell === undefined
      ? OPENING_FIGURES
      : `li[data-reader-section][data-cell=${JSON.stringify(previewCell)}]`;
  const opening = page.locator(selector).first();
  const hasOpening = await opening
    .waitFor({state: 'attached', timeout: OPENING_WAIT_MS})
    .then(() => true)
    .catch(() => false);
  if (hasOpening) {
    await opening.evaluate(element => {
      const output = element.querySelector('[data-output-card], .diagram, .katex-display') ?? element;
      output.scrollIntoView({block: 'center'});
    });
    await page.waitForFunction(
      selector => {
        const element = document.querySelector(selector);
        if (element === null) {
          return false;
        }
        const pending = '[data-pending="true"], .diagram:not([data-state="drawn"])';
        return !element.matches(pending) && element.querySelector(pending) === null;
      },
      selector,
      {timeout: FIGURE_MS}
    );
    const selected = await findPageCardOpening(page, previewCell);
    if (selected !== undefined) {
      await selected.figure.evaluate(element => element.scrollIntoView({block: 'center'}));
      await waitForFrame(page, selected.figure);
      await selected.figure.evaluate(async element => {
        if (element instanceof HTMLImageElement) {
          await element.decode();
          return;
        }
        await Promise.all([...element.querySelectorAll('img')].map(image => image.decode()));
      });
    }
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction(
    ({selector, previous}) => {
      const opening = document.querySelector(selector);
      if (opening === null) {
        return true;
      }
      const {width, height} = opening.getBoundingClientRect();
      const isStill = previous.width === width && previous.height === height;
      previous.width = width;
      previous.height = height;
      return isStill;
    },
    {selector, previous: {width: -1, height: -1}}
  );
}

/** @sideEffect Waits for a selected live frame's completed content. */
async function waitForFrame(page: Page, frame: Locator): Promise<void> {
  const live = (await frame.evaluate(element => element.tagName === 'IFRAME'))
    ? frame
    : frame.locator('iframe').first();
  if ((await live.count()) === 0) {
    return;
  }
  await live.waitFor({state: 'visible', timeout: FIGURE_MS});
  await page.waitForFunction(
    element => /--(?:view|frame)-height:\s*\d/.test(element?.getAttribute('style') ?? ''),
    await live.elementHandle(),
    {timeout: FIGURE_MS}
  );
  const title = await live.getAttribute('title');
  if (title?.startsWith(VIEW_TITLE_PREFIX)) {
    await page.waitForFunction(
      ({key, cellName}) => (Reflect.get(window, key) as Set<string>).has(cellName),
      {key: FINISHED_CELLS, cellName: title.slice(VIEW_TITLE_PREFIX.length)},
      {timeout: FIGURE_MS}
    );
  }
  await live
    .contentFrame()
    .locator('body')
    .evaluate(() => document.fonts.ready.then(() => undefined));
}
