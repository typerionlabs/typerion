import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderEarlyShell} from '#/shellHydration.fixture.tsx';

/*
 * Types.
 */

type HandoffFrame = {
  readonly drawer: string | undefined;
  readonly doubled: readonly string[];
  readonly missed: readonly string[];
};

/*
 * Constants.
 */

const DRAWER_SELECTOR = '[role="dialog"][aria-label="Your notebooks"]';
/** Inside the early drawer, below its controls and above its footer. */
const BLANK_SPOT = {x: 100, y: 500};
const EARLY_CONTROLS = '#notebooks-sidebar :is(button, a[href])';
const NATIVE_CONTROLS = '[role="dialog"] :is(button, a[href])';

/*
 * Tests.
 */

test('only one drawer is in reach at each frame of the native handoff, and taps and focus carry over', async () => {
  const shell = await renderEarlyShell();
  await page.getByRole('button', {name: 'Show sidebar'}).click();
  const early = page.getByRole('navigation', {name: 'Your notebooks'});
  await expect.poll(() => early.element().getBoundingClientRect().left).toBe(0);
  await expect.element(early.getByRole('button', {name: /^New notebook/})).toBeDisabled();
  const frames = traceHandoff(early.element());
  await shell.hydrate();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const trace = await frames.stop();
  expect(trace.filter(frame => frame.doubled.length > 0 || frame.missed.length > 0)).toEqual([]);
  expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull();
  await expect
    .element(page.getByRole('dialog', {name: 'Your notebooks'}).getByRole('button', {name: 'New notebook'}))
    .toBeEnabled();
});

test('keyboard focus in the early drawer moves to the same control in the native drawer', async () => {
  const shell = await renderEarlyShell();
  await userEvent.tab();
  const toggle = page.getByRole('button', {name: 'Show sidebar'});
  await expect.element(toggle).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  const close = page
    .getByRole('navigation', {name: 'Your notebooks'})
    .getByRole('button', {name: 'Hide sidebar'});
  await expect.element(close).toHaveFocus();
  await shell.hydrate();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  await expect
    .element(page.getByRole('dialog', {name: 'Your notebooks'}).getByRole('button', {name: 'Hide sidebar'}))
    .toHaveFocus();
});

test('the native drawer still takes over with focus in it when nothing marks the early drawer inert', async () => {
  const shell = await renderEarlyShell();
  holdOffInert(shell.container);
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await shell.hydrate();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const drawer = page.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer.getByRole('button', {name: 'Hide sidebar'})).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(drawer).not.toBeInTheDocument();
});

test('a press after keyboard focus in the early drawer lands on an available native control', async () => {
  const shell = await renderEarlyShell();
  holdOffInert(shell.container);
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  const early = page.getByRole('navigation', {name: 'Your notebooks'});
  await expect.element(early.getByRole('button', {name: 'Hide sidebar'})).toHaveFocus();
  // The early drawer itself, since the covered native drawer holds a navigation of the same name.
  const earlyNav = early.element();
  await shell.hydrate();
  await expect.poll(() => document.querySelector(DRAWER_SELECTOR)).not.toBeNull();
  expect(document.documentElement.dataset.sidebarDrawer).toBe('early');
  await page.elementLocator(earlyNav).click({position: BLANK_SPOT});
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  await expect.poll(() => document.activeElement?.matches(NATIVE_CONTROLS)).toBe(true);
});

test('a drawer closed during the handoff slides in when it opens again', async () => {
  const shell = await renderEarlyShell();
  holdOffInert(shell.container);
  await page.getByRole('button', {name: 'Show sidebar'}).click();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await shell.hydrate();
  await expect.poll(() => document.querySelector(DRAWER_SELECTOR)).not.toBeNull();
  expect(document.documentElement.dataset.sidebarDrawer).toBe('early');
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.querySelector(DRAWER_SELECTOR)).toBeNull();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const edges = traceDrawerEdge();
  await page.getByRole('button', {name: 'Show sidebar'}).click();
  await expect.poll(() => document.querySelector(DRAWER_SELECTOR)?.getBoundingClientRect().left).toBe(0);
  expect((await edges.stop()).some(left => left < 0)).toBe(true);
});

/*
 * Helpers.
 */

/**
 * Keeps React Aria's `inert` off `element`, the page it shuts behind an open sheet, so the slide's end
 * hands over.
 * @sideEffect Shadows `inert` on `element` until the test finishes.
 */
function holdOffInert(element: HTMLElement): void {
  Object.defineProperty(element, 'inert', {configurable: true, get: () => false, set: () => {}});
  onTestFinished(() => {
    Reflect.deleteProperty(element, 'inert');
  });
}

/**
 * Samples the native drawer's left edge each frame it is in the document.
 * @sideEffect Reads layout each frame until the returned stop, which waits two more frames.
 */
function traceDrawerEdge(): {stop: () => Promise<readonly number[]>} {
  const edges: number[] = [];
  let frame = 0;
  const sample = (): void => {
    const left = document.querySelector(DRAWER_SELECTOR)?.getBoundingClientRect().left;
    if (left !== undefined) {
      edges.push(left);
    }
    frame = requestAnimationFrame(sample);
  };
  frame = requestAnimationFrame(sample);
  return {
    stop: async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      cancelAnimationFrame(frame);
      return edges;
    }
  };
}

/**
 * Samples every frame for a control name a screen reader reaches in both drawers at once, and for
 * early controls whose spot a tap no longer lands on a reachable control of the same name.
 * Names follow each early control as hydration clears its startup explanation.
 * @sideEffect Reads layout each frame until the returned stop, which waits two more frames.
 */
function traceHandoff(early: Element): {stop: () => Promise<readonly HandoffFrame[]>} {
  const spots = [...early.querySelectorAll<HTMLElement>('button, a[href]')]
    .filter(checkIsReachable)
    .map(control => {
      const box = control.getBoundingClientRect();
      return {control, x: box.left + box.width / 2, y: box.top + box.height / 2};
    });
  const trace: HandoffFrame[] = [];
  let frame = 0;
  const sample = (): void => {
    const earlyNames = readReachableNames(EARLY_CONTROLS);
    const nativeNames = readReachableNames(NATIVE_CONTROLS);
    const missed = spots
      .filter(spot => {
        const hit = document.elementFromPoint(spot.x, spot.y)?.closest<HTMLElement>('button, a[href]');
        return (
          hit === null ||
          hit === undefined ||
          !checkIsReachable(hit) ||
          readName(hit) !== readName(spot.control)
        );
      })
      .map(spot => readName(spot.control));
    trace.push({
      drawer: document.documentElement.dataset.sidebarDrawer,
      doubled: earlyNames.filter(name => nativeNames.includes(name)),
      missed
    });
    frame = requestAnimationFrame(sample);
  };
  frame = requestAnimationFrame(sample);
  return {
    stop: async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      cancelAnimationFrame(frame);
      return trace;
    }
  };
}

function readReachableNames(selector: string): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].filter(checkIsReachable).map(readName);
}

function checkIsReachable(control: HTMLElement): boolean {
  return (
    control.getClientRects().length > 0 &&
    getComputedStyle(control).visibility === 'visible' &&
    control.closest('[inert], [aria-hidden="true"]') === null
  );
}

function readName(control: HTMLElement): string {
  return control.getAttribute('aria-label') ?? control.textContent.trim();
}
