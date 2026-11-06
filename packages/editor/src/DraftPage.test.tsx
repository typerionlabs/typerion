import {QueryClient} from '@tanstack/react-query';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {createMemoryHost, SAMPLE_ID, SAMPLE_OPENING} from '#/host.fixture.ts';
import {AppShell, DraftPage, EditorProvider} from '#/index.ts';

/*
 * Tests.
 */

test('a draft server-renders its cells as plain code, so the first paint shows them before the editor loads', () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['notebook', SAMPLE_ID], SAMPLE_OPENING);

  const html = renderToString(
    <EditorProvider
      host={createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'})}
      queryClient={queryClient}
    >
      <AppShell currentId={SAMPLE_ID}>
        <DraftPage id={SAMPLE_ID} />
      </AppShell>
    </EditorProvider>
  );

  expect(html).toContain('aria-label="Source of cell area"');
  expect(html).toContain('export const area = Math.PI * radius ** 2;');
  expect(html).toContain('aria-label="Run cell circle"');
});

test('controls that work only once the page hydrates are unavailable in the server render', () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['notebook', SAMPLE_ID], SAMPLE_OPENING);

  const html = renderToString(
    <EditorProvider
      host={createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'})}
      queryClient={queryClient}
    >
      <AppShell currentId={SAMPLE_ID}>
        <DraftPage id={SAMPLE_ID} />
      </AppShell>
    </EditorProvider>
  );

  expect(readButtonTag(html, 'New notebook')).toContain('disabled');
  expect(readButtonTag(html, 'aria-label="Run cell circle"')).toContain('disabled');
});

/*
 * Helpers.
 */

/** The opening tag of the first button whose tag or content holds `marker`. */
function readButtonTag(html: string, marker: string): string {
  const button = html.split('<button').find(part => part.split('</button>')[0]?.includes(marker));
  if (button === undefined) {
    throw new Error(`The page has no button with ${marker}.`);
  }
  return button.slice(0, button.indexOf('>'));
}
