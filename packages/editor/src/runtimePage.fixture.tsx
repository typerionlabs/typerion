import {QueryClient} from '@tanstack/react-query';
import {render} from 'vitest-browser-react';

import {DraftPage} from '#/DraftPage.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';

/*
 * Helpers.
 */

/**
 * The editor on `text`, with its cells run in the sandbox `globalSetup` serves, on the notebook's own
 * `*.localhost` origin.
 * @sideEffect Renders the page.
 */
export function renderRunnablePage(text: string): ReturnType<typeof render> {
  const host = createMemoryHost({
    sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
    notebooks: {runnable: text}
  });
  return render(
    <EditorProvider host={host} queryClient={new QueryClient()}>
      <DraftPage id="runnable" />
    </EditorProvider>
  );
}
