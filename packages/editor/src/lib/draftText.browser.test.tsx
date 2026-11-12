import {QueryClient} from '@tanstack/react-query';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {AppProvider} from '#/AppProvider.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {createDraftHolds, useDraftText} from '#/lib/draftText.ts';

/*
 * Tests.
 */

test('a field that unmounts while it holds a draft releases its hold', async () => {
  const holds = createDraftHolds();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const queryClient = new QueryClient();
  const tree = (isShown: boolean) => (
    <AppProvider host={host} queryClient={queryClient}>
      <EditorProvider holds={holds}>{isShown && <DraftField />}</EditorProvider>
    </AppProvider>
  );
  const screen = await render(tree(true));
  await expect.element(screen.getByRole('textbox', {name: 'Draft'})).toBeVisible();
  expect(holds.count()).toBe(1);

  // The field is never focused, so no blur commits it on the way out.
  await screen.rerender(tree(false));
  await expect.element(screen.getByRole('textbox', {name: 'Draft'})).not.toBeInTheDocument();
  expect(holds.count()).toBe(0);
});

/*
 * Helpers.
 */

function DraftField() {
  const {fieldProps} = useDraftText<HTMLInputElement, 'enter'>({
    initial: 'kept',
    readKey: () => undefined,
    commit: () => 'closed',
    cancel: () => undefined
  });
  return <input aria-label="Draft" {...fieldProps} />;
}
