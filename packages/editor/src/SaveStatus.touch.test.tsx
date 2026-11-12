import '#/index.css';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {tapFinger} from '@typerionlabs/ui/testing/pointer';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import type {SaveState} from '#/draftSaver.ts';
import {createMemoryHost, OTHER_ID} from '#/host.fixture.ts';
import {SaveStatus} from '#/SaveStatus.tsx';

/*
 * Constants.
 */

const REFUSAL = 'Storage is full.';

const LATER_SENTENCE = `Couldn’t save. ${REFUSAL} Your edits are still on this page, and Typerion tries again shortly.`;

const FAILED_LATER: SaveState = {kind: 'failed', message: REFUSAL, retry: 'later'};

/** A bar narrow enough that a failure folds to its short words. */
const NARROW_BAR_PX = 400;

/*
 * Tests.
 */

test('a folded failure opens its whole sentence on a tap', async () => {
  const screen = await render(<FoldedFailure />);
  const tip = screen.getByRole('button', {name: 'Why it’s not saved'});
  await expect.element(tip).toBeVisible();

  await tapFinger(tip.element());

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent(LATER_SENTENCE);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

/** A failure in a bar too narrow for its whole sentence, which its container queries measure. */
function FoldedFailure() {
  const {store} = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  return (
    <QueryClientProvider client={new QueryClient()}>
      <header
        data-page-bar
        data-fold="normal"
        style={{
          containerName: 'pageBar',
          containerType: 'inline-size',
          width: NARROW_BAR_PX,
          display: 'flex'
        }}
      >
        <SaveStatus saveState={FAILED_LATER} notebookId={OTHER_ID} store={store} confirmedAt={undefined} />
      </header>
    </QueryClientProvider>
  );
}
