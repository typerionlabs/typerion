import '#/index.css';
import {readTableFile} from '@typerionlabs/format/data';
import type {DataSettings} from '@typerionlabs/format/data';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';

import {DataGrid} from '#/DataGrid.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const PHONE_WIDTH_PX = 320;
const PHONE_HEIGHT_PX = 720;
const TOUCH_TARGET_PX = 44;
const HIT_EDGE_INSET_PX = 1;
const SOURCE = 'name,kelvin\nRigel,12100';
const COLUMNS: DataSettings = {key: 'name', set: [], types: []};

/*
 * Tests.
 */

test('a coarse grid keeps full row and add-column targets inside a phone without widening the add face', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(PHONE_WIDTH_PX, PHONE_HEIGHT_PX);
  const screen = await render(<WritableGrid />);
  await document.fonts.ready;
  const value = screen.getByRole('gridcell', {name: '12100', exact: true});
  const rowBox = value.element().getBoundingClientRect();
  expect(rowBox.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapPoint({x: rowBox.left + rowBox.width / 2, y: rowBox.bottom - HIT_EDGE_INSET_PX});
  await expect.element(value).toHaveAttribute('aria-selected', 'true');

  const addColumn = screen.getByRole('button', {name: 'Add column', exact: true}).element();
  const box = addColumn.getBoundingClientRect();
  expect(box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(box.width).toBeLessThan(TOUCH_TARGET_PX);
  const reach = {x: box.left + TOUCH_TARGET_PX - HIT_EDGE_INSET_PX, y: box.top + box.height / 2};
  expect(document.elementFromPoint(reach.x, reach.y)).toBe(addColumn);
  await tapPoint(reach);
  await expect
    .poll(() =>
      readTableFile(screen.getByLabelText('Stored CSV').element().textContent ?? '', 'measured.csv')
    )
    .toEqual({
      records: [
        ['name', 'kelvin', expect.any(String)],
        ['Rigel', '12100', '']
      ]
    });
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

/*
 * Helpers.
 */

function WritableGrid() {
  const [store] = useState(createEditorStore);
  const [snapshot, setSnapshot] = useState({source: SOURCE, columns: COLUMNS});
  return (
    <Provider store={store}>
      <DataGrid
        cellName="measured"
        {...snapshot}
        onChange={(source, columns) => setSnapshot({source, columns})}
        onViewChange={() => undefined}
        onRun={() => undefined}
        onActionsChange={() => undefined}
      />
      <output aria-label="Stored CSV">{snapshot.source}</output>
    </Provider>
  );
}

/** @sideEffect Sends trusted touch input in the runner window's coordinates. */
async function tapPoint(point: {x: number; y: number}): Promise<void> {
  const frame = window.frameElement?.getBoundingClientRect();
  let touch = point;
  if (frame !== undefined) {
    const scale = frame.width / window.innerWidth;
    touch = {x: frame.left + point.x * scale, y: frame.top + point.y * scale};
  }
  try {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [touch]});
  } finally {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  }
}
