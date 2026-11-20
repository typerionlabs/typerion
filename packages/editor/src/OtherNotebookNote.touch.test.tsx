import '#/index.css';
import {readTouchReach} from '@typerionlabs/ui/testing/pointer';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {writeConvertPrompt} from '#/otherNotebook.ts';
import {OtherNotebookNote} from '#/OtherNotebookNote.tsx';

/*
 * Constants.
 */

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('on a touch screen Copy prompt reaches a finger', async () => {
  const screen = await render(
    <OtherNotebookNote other={{kind: 'jupyter', fileName: 'stars.ipynb'}} writePrompt={writeConvertPrompt} />
  );
  const copy = screen.getByRole('button', {name: 'Copy prompt', exact: true});

  await expect.element(copy).toBeVisible();

  const reach = readTouchReach(copy.element());
  expect(Math.min(reach.width, reach.height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
});
