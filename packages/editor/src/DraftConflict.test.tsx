import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {DraftConflict} from '#/DraftConflict.tsx';

/*
 * Constants.
 */

const DESKTOP = {width: 1200, height: 800};

const PHONE = {width: 320, height: 640};

const CONSEQUENCE =
  "Replace your edits with the ones saved elsewhere? Your edits on this page are dropped, and you can't get them back.";

/*
 * Tests.
 */

for (const size of [DESKTOP, PHONE]) {
  test(`at ${size.width} px wide, taking theirs says the author's edits are gone for good before it replaces them`, async () => {
    await page.viewport(size.width, size.height);
    const onTakeTheirs = vi.fn();
    const screen = await render(
      <DraftConflict
        problem={undefined}
        onKeepMine={() => undefined}
        onDownloadMine={() => undefined}
        onTakeTheirs={onTakeTheirs}
      />
    );

    await screen.getByRole('button', {name: 'Take theirs'}).click();

    const consequence = screen.getByText(CONSEQUENCE);
    await expect.element(consequence).toBeVisible();
    // The whole sentence wraps inside the screen rather than running off its edge.
    expect(consequence.element().getBoundingClientRect().right).toBeLessThanOrEqual(size.width);
    expect(onTakeTheirs).not.toHaveBeenCalled();
    await screen.getByRole('button', {name: 'Replace', exact: true}).click();
    expect(onTakeTheirs).toHaveBeenCalledOnce();
  });
}
