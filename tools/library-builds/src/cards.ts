/*
 * Shoots each library notebook's preview card into the library, in each theme, for a front page to show
 * above the notebook's title. Run it by hand against a served app, with the network, whenever a library
 * notebook's opening figure changes, with `TYPERION_CARDS_ORIGIN` naming the app, such as
 * `TYPERION_CARDS_ORIGIN=http://localhost:5390 bun run cards:write`. Names after it, such as `stars`,
 * shoot only those notebooks. The library keeps the cards it writes.
 */

import {mkdirSync, writeFileSync} from 'node:fs';

import {readNotebookFile} from '@typerionlabs/format';
import {readLibraryNotebook} from '@typerionlabs/library';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';
import {shootPageCard} from '@typerionlabs/run/card';
import {chromium} from 'playwright-core';
import type {Page} from 'playwright-core';

import {listNamedNotebooks} from '#/namedNotebooks.ts';

/*
 * Constants.
 */

const CARDS = new URL('../../../packages/library/src/cards/', import.meta.url);

const THEMES = ['light', 'dark'] as const;

/** Wide enough that an article lays out at its reading measure, as a desktop reader sees it. */
const VIEWPORT = {width: 1200, height: 900};

/** Twice the CSS pixels, so a card's figure stays crisp. */
const CAPTURE_SCALE = 2;

/** A first figure may wait on Python or R, which load from the network. */
const FIGURE_MS = 180_000;

/** After a frame reports its height, its drawing may still settle for a moment. */
const SETTLE_MS = 2000;

/** The notebooks named on the command line, or none for every notebook. */
const ONLY_NAMES: readonly string[] = process.argv.slice(2);

const FIGURE_FRAMES = 'iframe[title^="View of cell "], iframe[title^="Figure of cell "]';
const OPENING_FIGURES = 'li[data-reader-section] :is(figure[data-output-card], .diagram, .katex-display)';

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
const browser = await chromium.launch({headless: true});
try {
  for (const node of notebooks) {
    const snapshot = await readLibraryNotebook(node.workspace, node.name);
    const notebook = snapshot === undefined ? undefined : readNotebookFile(snapshot.source).notebook;
    if (notebook === undefined) {
      throw new Error(`${node.workspace}/${node.name} isn't a readable notebook.`);
    }
    for (const theme of THEMES) {
      const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: CAPTURE_SCALE,
        colorScheme: theme
      });
      const page = await context.newPage();
      await replayLibraryFeeds(page);
      await page.goto(new URL(`/${node.workspace}/${node.name}`, origin).href);
      await waitForOpening(page, notebook.preview);
      const card = await shootPageCard(page, {previewCell: notebook.preview});
      if (card === undefined) {
        throw new Error(`${node.workspace}/${node.name} shows nothing a card could open with.`);
      }
      mkdirSync(new URL(`${node.workspace}/`, CARDS), {recursive: true});
      writeFileSync(
        new URL(`${node.workspace}/${node.name}.${theme}.webp`, CARDS),
        Buffer.from(card.webp, 'base64')
      );
      writeFileSync(
        new URL(`${node.workspace}/${node.name}.${theme}.narrow.webp`, CARDS),
        Buffer.from(card.narrowWebp, 'base64')
      );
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
    .waitFor({state: 'attached', timeout: SETTLE_MS * 5})
    .then(() => true)
    .catch(() => false);
  if (hasOpening) {
    await opening.evaluate(element => {
      const output = element.querySelector('figure[data-output-card], .diagram, .katex-display') ?? element;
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
    const frame = opening.locator(FIGURE_FRAMES).first();
    if ((await frame.count()) > 0) {
      await frame.waitFor({state: 'visible', timeout: FIGURE_MS});
      await page.waitForFunction(
        element => /--(?:view|frame)-height:\s*\d/.test(element?.getAttribute('style') ?? ''),
        await frame.elementHandle(),
        {timeout: FIGURE_MS}
      );
    }
    await opening.evaluate(async element => {
      await Promise.all([...element.querySelectorAll('img')].map(image => image.decode()));
    });
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(SETTLE_MS);
}
