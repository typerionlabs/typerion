import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import {StrictMode} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {DraftPage} from '#/DraftPage.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

/** Each check the page asks for, which the test answers when it chooses. */
const checks = vi.hoisted(() => [] as ((outcome: CheckOutcome) => void)[]);

vi.mock('@typerionlabs/compiler/browser', () => ({
  createNotebookChecker: () => ({
    check: () => new Promise<CheckOutcome>(settle => checks.push(settle)),
    dispose: () => undefined
  })
}));

/** Another site than the test page's, which no server answers, since these tests never run a cell. */
const SANDBOX_ORIGIN = 'http://sandbox.localhost:1';

/*
 * Tests.
 */

test("a closed notebook's late check says nothing about the notebook opened after it", async () => {
  checks.length = 0;
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const queryClient = new QueryClient();
  const screen = await render(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await vi.waitFor(() => expect(checks).toHaveLength(1));

  await screen.rerender(<Page host={host} queryClient={queryClient} id={OTHER_ID} />);
  await vi.waitFor(() => expect(checks).toHaveLength(2));
  checks[0]?.({kind: 'crashed', message: 'The closed notebook’s checker stopped.'});

  await expect.element(screen.getByRole('status').filter({hasText: 'Type-checking…'})).toBeVisible();
  expect(screen.container.textContent).not.toContain('The closed notebook’s checker stopped.');
});

test('a notebook whose effects React closes and reopens, as strict mode does, still hears its check', async () => {
  checks.length = 0;
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const screen = await render(
    <StrictMode>
      <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />
    </StrictMode>
  );
  await vi.waitFor(() => expect(checks.length).toBeGreaterThan(0));

  for (const settle of checks) {
    settle({
      kind: 'checked',
      result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
    });
  }

  await expect.element(screen.getByText('No type errors')).toBeVisible();
});

/*
 * Components.
 */

function Page({host, queryClient, id}: {host: EditorHost; queryClient: QueryClient; id: string}) {
  return (
    <EditorProvider host={host} queryClient={queryClient}>
      <DraftPage id={id} />
    </EditorProvider>
  );
}
