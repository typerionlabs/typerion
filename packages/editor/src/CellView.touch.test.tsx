import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import {renderTallCell} from '#/cellFill.fixture.tsx';
import {holdViewport, LONG_CELL_NAME, PHONE_PX, RAN_RUN, renderPhoneHeader} from '#/cellHeader.fixture.tsx';
import type {CellProblem} from '#/cellProblems.ts';
import {FIXABLE_PROBLEM, FixableCell} from '#/fixableCell.fixture.tsx';
import {IDLE_RUN} from '#/runStates.ts';

/*
 * Constants.
 */

/** A phone's page, 320 px, less its gutters: the narrowest a cell's header gets. */
const NARROWEST_HEADER_PX = 288;

/** A small button's one-line height, `control.sm`. */
const SMALL_BUTTON_PX = 28;

/** Each one line, but too long for two to share a row in the narrowest cell, so the three stack. */
const STACKED_TITLES = [
  'Import PLACES from cell:one',
  'Import PLACES from cell:two',
  'Import PLACES from cell:six'
] as const;

const STACKED_PROBLEM: CellProblem = {
  ...FIXABLE_PROBLEM,
  fixes: STACKED_TITLES.map(title => ({kind: 'edit', title, edits: []}))
};

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/** A whole pixel clear of the exact midpoint, which neither button need claim. */
const HIT_INSET_PX = 1;

/*
 * Tests.
 */

test.each(['ts', 'md', 'view'] as const)(
  'a tap below %s source focuses the end without growing the cell',
  async language => {
    await holdViewport({width: 1280, height: 900});
    const {article, body, height, source, view} = await renderTallCell(language);
    const box = view.contentDOM.getBoundingClientRect();
    expect(box.bottom).toBe(body.getBoundingClientRect().bottom);
    expect(article.getBoundingClientRect().height).toBe(height);
    const targets = [view.contentDOM, ...view.dom.querySelectorAll<HTMLElement>('.cm-gutters')];
    for (const target of targets) {
      view.dispatch({selection: {anchor: 0}});
      view.contentDOM.blur();
      const targetBox = target.getBoundingClientRect();
      const frame = window.frameElement?.getBoundingClientRect();
      const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
      const point = {
        x: (frame?.left ?? 0) + (targetBox.left + 2) * scale,
        y: (frame?.top ?? 0) + (targetBox.bottom - 12) * scale
      };
      try {
        await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
      } finally {
        await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      }
      await expect.element(view.contentDOM).toHaveFocus();
      expect(view.state.selection.main.head).toBe(source.length);
      expect(view.state.selection.main.empty).toBe(true);
      expect(article.getBoundingClientRect().height).toBe(height);
    }
  }
);

test('on a touch screen a tap on or between stacked fixes lands on the nearer one, never the other', async () => {
  const screen = await render(
    <div style={{width: `${NARROWEST_HEADER_PX}px`}}>
      <FixableCell onApplyFix={() => undefined} problem={STACKED_PROBLEM} />
    </div>
  );
  const list = screen.getByRole('list', {name: 'Type errors'});
  await expect.element(list.getByRole('button', {name: STACKED_TITLES[2]})).toBeVisible();
  const fixes = STACKED_TITLES.map(title => list.getByRole('button', {name: title}).element());
  list.element().scrollIntoView({block: 'center'});
  const boxes = fixes.map(fix => fix.getBoundingClientRect());

  for (const [index, box] of boxes.entries()) {
    expect(readTapped(box.left + box.width / 2, box.top + box.height / 2)).toBe(fixes[index]);
    const next = boxes[index + 1];
    if (next === undefined) {
      continue;
    }
    expect(next.top - box.bottom).toBe(TOUCH_TARGET_PX - SMALL_BUTTON_PX);
    const middle = (box.bottom + next.top) / 2;
    const x = box.left + HIT_INSET_PX;
    expect(readTapped(x, middle - HIT_INSET_PX)).toBe(fixes[index]);
    expect(readTapped(x, middle + HIT_INSET_PX)).toBe(fixes[index + 1]);
  }
});

test('on a touch phone, Run is a finger wide and the header still fits beside a long name', async () => {
  await holdViewport(PHONE_PX);
  const {screen, header} = await renderPhoneHeader(RAN_RUN);

  const run = screen.getByRole('button', {name: `Run cell ${LONG_CELL_NAME}`}).element();
  expect(run.getBoundingClientRect().width).toBe(TOUCH_TARGET_PX);
  await expect.element(screen.getByRole('button', {name: 'Notebook exports'})).toBeVisible();
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
});

test('on a touch screen an empty output names no keys to press', async () => {
  const {screen} = await renderPhoneHeader(IDLE_RUN, 'idle');
  const output = screen.getByRole('region', {name: 'Output of cell idle'});
  await expect.element(output).toBeVisible();
  expect((output.element() as HTMLElement).innerText).not.toMatch(/Enter/);
});

test('on a touch screen a Run that waits for the runtime reads as unavailable', async () => {
  const {screen} = await renderPhoneHeader(RAN_RUN, 'spin', 'loading');
  const run = screen.getByRole('button', {name: 'Run cell spin', exact: true});

  await expect.element(run).toBeDisabled();
});

/*
 * Helpers.
 */

/** The button a tap at a point in the page's own pixels would press, or none. */
function readTapped(x: number, y: number): Element | null | undefined {
  return document.elementFromPoint(x, y)?.closest('button');
}
