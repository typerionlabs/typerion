import '#/index.css';
import {EditorView} from '@codemirror/view';
import {Provider} from 'react-redux';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import {readFirstCellExample} from '#/firstCellExample.ts';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const HIT_EDGE_INSET_PX = 1;

/*
 * Tests.
 */

test('a touch screen offers the example by its button, not by Tab', async () => {
  const source = {current: ''};
  const screen = await render(
    <Provider store={createEditorStore()}>
      <div style={{paddingBlock: TOUCH_TARGET_PX}}>
        <CellEditor
          cell={{name: 'first', language: 'ts', source: ''}}
          readSource={() => source.current}
          problems={[]}
          checkedSource={undefined}
          example={() => undefined}
          links={{
            onSourceChange: next => {
              source.current = next;
            },
            onRun: () => undefined,
            languageService: undefined,
            onViewChange: () => undefined
          }}
        />
      </div>
    </Provider>
  );
  const action = screen.getByRole('button', {name: 'Use this example'});
  await expect.element(action).toBeVisible();
  await expect.element(screen.getByText('Tab to use', {exact: true})).not.toBeVisible();
  const box = action.element().getBoundingClientRect();
  const centreX = box.left + box.width / 2;
  const centreY = box.top + box.height / 2;
  const reach = TOUCH_TARGET_PX / 2 - HIT_EDGE_INSET_PX;
  for (const y of [centreY - reach, centreY + reach]) {
    expect(action.element().contains(document.elementFromPoint(centreX, y)), `at ${y}`).toBe(true);
  }
  await userEvent.click(action);
  // A tap before the editor loads queues the example, which arrives when the editor mounts.
  await expect.poll(() => source.current).toBe(readFirstCellExample('ts'));
  const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(editor).toHaveFocus();
  const view = EditorView.findFromDOM(editor.element() as HTMLElement)!;
  expect(view.state.selection.main.empty).toBe(true);
  expect(view.state.selection.main.head).toBe(view.state.doc.length);
});
