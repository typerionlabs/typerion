import {expect, test} from '@playwright/test';

import {choosePreview, openNotebookText, waitForHydration} from './page.fixture.ts';

/*
 * Types.
 */

type PlaceRect = {
  readonly cell: string;
  readonly top: number;
  readonly bottom: number;
  readonly height: number;
  readonly scrollY: number;
};

type PlaceObservation = {
  readonly mode: 'Edit' | 'Preview';
  readonly baseline: {readonly cell: string; readonly offset: number};
  settled: PlaceRect | undefined;
};

/*
 * Constants.
 */

const CELL_COUNT = 48;
const DEEP_CELL = 32;
const PHONE_WIDTH = 320;
const DESKTOP_WIDTH = 1280;
const VIEWPORT_HEIGHT = 900;
const VISIBLE_OFFSET = -40;
const OFFSET_TOLERANCE_PX = 1;
const TARGET_ID = `cell-section-${DEEP_CELL}`;
const PROOF_PREFIX = 'EDITOR_PLACE_PROBE:';
const MAX_PROOF_EVENTS = 24;
const MAX_PROOF_STRING_LENGTH = 512;
const PLACE_KEY_PREFIX = 'typerion:editor-place:browser:';
const NOTEBOOK = `---
typerion: 1
title: A long notebook
summary: A reload remembers the cell, not the document's old height.
---

${Array.from(
  {length: CELL_COUNT},
  (_, index) => `<!-- cell section-${index} -->
## Section ${index}

This section has its own place in a long notebook.

A reload keeps the same logical cell even before the editors finish mounting.
`
).join('\n')}`;

/*
 * Tests.
 */

test('a deep reload returns to the same partially visible cell in Edit and Preview', async ({
  page,
  isMobile
}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  // Native history restoration would hide a missing application restore on an unchanged document.
  await page.addInitScript(() => {
    history.scrollRestoration = 'manual';
  });
  const events: unknown[] = [];
  const observations: PlaceObservation[] = [];
  let omittedEvents = 0;
  page.on('console', message => {
    const text = message.text();
    if (!text.startsWith(PROOF_PREFIX)) {
      return;
    }
    if (events.length === MAX_PROOF_EVENTS) {
      omittedEvents += 1;
      return;
    }
    const event: unknown = JSON.parse(text.slice(PROOF_PREFIX.length));
    events.push(event);
  });
  await page.addInitScript(installPlaceProbe, {
    targetId: TARGET_ID,
    storagePrefix: PLACE_KEY_PREFIX,
    prefix: PROOF_PREFIX,
    maxStringLength: MAX_PROOF_STRING_LENGTH
  });
  await openNotebookText(page, 'long-notebook.typerion.md', NOTEBOOK);
  const target = page.locator(`#${TARGET_ID}`);

  try {
    for (const mode of ['Edit', 'Preview'] as const) {
      if (mode === 'Preview') {
        await choosePreview(page);
      }
      await expect(target).toContainText(`Section ${DEEP_CELL}`);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const baseline = await target.evaluate((cell, offset) => {
        window.scrollTo({
          top: window.scrollY + cell.getBoundingClientRect().top - offset,
          behavior: 'instant'
        });
        return {cell: cell.id, offset: cell.getBoundingClientRect().top};
      }, VISIBLE_OFFSET);
      const before = baseline.offset;
      const observation: PlaceObservation = {mode, baseline, settled: undefined};
      observations.push(observation);
      await test.info().attach(`${mode}-baseline`, {
        body: JSON.stringify(baseline),
        contentType: 'application/json'
      });
      expect(before).toBeLessThan(0);
      await expect(target).toBeInViewport();

      await page.reload();
      await waitForHydration(page);
      await expect(target).toContainText(`Section ${DEEP_CELL}`);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      observation.settled = await target.evaluate(readPlaceRect);
      await test.info().attach(`${mode}-place-diagnostic`, {
        body: JSON.stringify({observation, events, omittedEvents}),
        contentType: 'application/json'
      });
      await expect
        .poll(async () => {
          observation.settled = await target.evaluate(readPlaceRect);
          return Math.abs(observation.settled.top - before);
        })
        .toBeLessThanOrEqual(OFFSET_TOLERANCE_PX);
      const after = await target.evaluate(cell => cell.getBoundingClientRect().top);
      await test.info().attach(`${mode}-place`, {
        body: JSON.stringify({
          target: TARGET_ID,
          before,
          after,
          width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH
        }),
        contentType: 'application/json'
      });
      await page.screenshot({path: test.info().outputPath(`${mode}-restored-place.png`)});
    }
  } finally {
    console.log(`EDITOR_PLACE_DIAGNOSTIC ${JSON.stringify({observations, events, omittedEvents})}`);
  }
});

/*
 * Helpers.
 */

/** @sideEffect Reads cell layout and the document's scroll position. */
function readPlaceRect(cell: Element): PlaceRect {
  const box = cell.getBoundingClientRect();
  return {cell: cell.id, top: box.top, bottom: box.bottom, height: box.height, scrollY: window.scrollY};
}

/** @sideEffect Records real save, scroll and consume boundaries in the browser console. */
function installPlaceProbe({
  targetId,
  storagePrefix,
  prefix,
  maxStringLength
}: {
  readonly targetId: string;
  readonly storagePrefix: string;
  readonly prefix: string;
  readonly maxStringLength: number;
}): void {
  if (window.top !== window) {
    return;
  }
  const setItem = Storage.prototype.setItem;
  const removeItem = Storage.prototype.removeItem;
  const getItem = Storage.prototype.getItem;
  const scrollTo = window.scrollTo;
  Storage.prototype.setItem = function (this: Storage, key, value): void {
    if (typeof key !== 'string' || !key.startsWith(storagePrefix)) {
      return setItem.call(this, key, value);
    }
    observe('save', setItem, this, [key, value]);
  };
  Storage.prototype.removeItem = function (this: Storage, key): void {
    if (typeof key !== 'string' || !key.startsWith(storagePrefix)) {
      return removeItem.call(this, key);
    }
    observe('consume', removeItem, this, [key]);
  };
  Storage.prototype.getItem = function (this: Storage, key): string | null {
    if (typeof key !== 'string' || !key.startsWith(storagePrefix)) {
      return getItem.call(this, key);
    }
    return observe('read', getItem, this, [key]);
  };
  window.scrollTo = function (
    this: Window,
    ...args: [options?: ScrollToOptions] | [x: number, y: number]
  ): void {
    observe('scroll', scrollTo, this, args);
  };

  /** @sideEffect Calls the original browser method and records its boundaries. */
  function observe<Result>(
    operation: 'save' | 'consume' | 'scroll' | 'read',
    method: (...args: never[]) => Result,
    receiver: Storage | Window,
    args: readonly unknown[]
  ): Result {
    emit(`${operation}-before`, args);
    let result: Result;
    try {
      result = Reflect.apply(method, receiver, args) as Result;
    } catch (error) {
      emit(`${operation}-threw`, args, error);
      throw error;
    }
    emit(`${operation}-after`, args, undefined, result);
    return result;
  }

  /** @sideEffect Reads layout and emits bounded diagnostic events. */
  function emit(phase: string, args: readonly unknown[], error?: unknown, result?: unknown): void {
    try {
      const cell = document.getElementById(targetId);
      const box = cell?.getBoundingClientRect();
      const busyBefore =
        cell === null
          ? undefined
          : [...document.querySelectorAll('[data-text-prose][aria-busy="true"]')].filter(
              prose => (cell.compareDocumentPosition(prose) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
            ).length;
      console.debug(
        `${prefix}${JSON.stringify({
          phase,
          at: performance.timeOrigin + performance.now(),
          args: args.map(value => (typeof value === 'string' ? value.slice(0, maxStringLength) : value)),
          cell: cell?.id,
          top: box?.top,
          bottom: box?.bottom,
          height: box?.height,
          scrollY: window.scrollY,
          busyBefore,
          targetBusy: cell?.querySelector('[data-text-prose]')?.getAttribute('aria-busy') ?? undefined,
          fonts: document.fonts.status,
          dpr: window.devicePixelRatio,
          viewport: {width: window.innerWidth, height: window.innerHeight},
          error: error instanceof Error ? error.name : undefined,
          result: typeof result === 'string' ? result.slice(0, maxStringLength) : result
        })}`
      );
    } catch {
      // An observation must never replace the real browser call's result or exception.
    }
  }
}
