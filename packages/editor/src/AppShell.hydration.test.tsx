import '#/index.css';
import {moveMouse} from '@typerionlabs/ui/testing/pointer';
import {expect, test} from 'vitest';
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

const VIEWPORT_INSET_PX = 1;
const PAGE_TRIGGER_SELECTOR = 'header[data-page-bar] [data-sidebar-toggle]';
const DRAWER_CONTROLS = '#notebooks-sidebar :is(button, a[href]), [role="dialog"] :is(button, a[href])';

/*
 * Tests.
 */

test('a drawer opened before hydration returns focus to its visible page trigger after native handoff', async () => {
  const shell = await renderEarlyShell();
  const trigger = readPageTrigger(shell.container);
  const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
  await moveMouse(away);
  const restingFeedback = getComputedStyle(trigger).backgroundImage;
  await page.getByRole('button', {name: 'Open sidebar'}).click();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await expect
    .element(
      page.getByRole('navigation', {name: 'Your notebooks'}).getByRole('button', {name: 'Close sidebar'})
    )
    .toHaveFocus();
  await moveMouse(away);
  expect(trigger.hasAttribute('aria-expanded')).toBe(false);
  expect(getComputedStyle(trigger).backgroundImage).toBe(restingFeedback);
  await shell.hydrate();
  const drawer = page.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const hydratedTrigger = readPageTrigger(shell.container);
  expect(hydratedTrigger.hasAttribute('aria-expanded')).toBe(false);
  expect(getComputedStyle(hydratedTrigger).backgroundImage).toBe(restingFeedback);
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', {name: 'Open sidebar'})).toHaveFocus();
});

test('only one drawer is in reach at each frame of the native handoff, and taps and focus carry over', async () => {
  const shell = await renderEarlyShell();
  await page.getByRole('button', {name: 'Open sidebar'}).click();
  const early = page.getByRole('navigation', {name: 'Your notebooks'});
  await expect.poll(() => early.element().getBoundingClientRect().left).toBe(0);
  const frames = traceHandoff(early.element());
  await shell.hydrate();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const trace = await frames.stop();
  expect(trace.filter(frame => frame.doubled.length > 0 || frame.missed.length > 0)).toEqual([]);
  expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull();
});

test('keyboard focus in the early drawer moves to the same control in the native drawer', async () => {
  const shell = await renderEarlyShell();
  await userEvent.tab();
  const toggle = page.getByRole('button', {name: 'Open sidebar'});
  await expect.element(toggle).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  const close = page
    .getByRole('navigation', {name: 'Your notebooks'})
    .getByRole('button', {name: 'Close sidebar'});
  await expect.element(close).toHaveFocus();
  await shell.hydrate();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  await expect
    .element(page.getByRole('dialog', {name: 'Your notebooks'}).getByRole('button', {name: 'Close sidebar'}))
    .toHaveFocus();
});

/*
 * Helpers.
 */

/**
 * Samples every frame for drawer controls two of which a screen reader reaches under one name, and for
 * early controls whose spot a tap no longer lands on a reachable control of the same name.
 * @sideEffect Reads layout each frame until the returned stop, which waits two more frames.
 */
function traceHandoff(early: Element): {stop: () => Promise<readonly HandoffFrame[]>} {
  const spots = [...early.querySelectorAll<HTMLElement>('button, a[href]')]
    .filter(checkIsReachable)
    .map(control => {
      const box = control.getBoundingClientRect();
      return {name: readName(control), x: box.left + box.width / 2, y: box.top + box.height / 2};
    });
  const trace: HandoffFrame[] = [];
  let frame = 0;
  const sample = (): void => {
    const names = [...document.querySelectorAll<HTMLElement>(DRAWER_CONTROLS)]
      .filter(checkIsReachable)
      .map(readName);
    const missed = spots
      .filter(spot => {
        const hit = document.elementFromPoint(spot.x, spot.y)?.closest<HTMLElement>('button, a[href]');
        return hit === null || hit === undefined || !checkIsReachable(hit) || readName(hit) !== spot.name;
      })
      .map(spot => spot.name);
    trace.push({
      drawer: document.documentElement.dataset.sidebarDrawer,
      doubled: names.filter((name, index) => names.indexOf(name) !== index),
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

/** The page's trigger remains mounted but inert behind the open drawer. */
function readPageTrigger(container: Element): HTMLButtonElement {
  const trigger = container.querySelector<HTMLButtonElement>(PAGE_TRIGGER_SELECTOR);
  if (trigger === null) {
    throw new Error('The page drawer trigger must stay mounted.');
  }
  return trigger;
}
