import {QueryClient} from '@tanstack/react-query';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {AppProvider, AppShell} from '#/app.ts';
import {createMemoryHost, SAMPLE_ID, SAMPLE_OPENING} from '#/host.fixture.ts';
import {DraftPage} from '#/index.ts';

/*
 * Tests.
 */

test('a draft server-renders its cells as plain code, so the first paint shows them before the editor loads', () => {
  const html = renderDraftPage();

  expect(html).toContain('aria-label="Source of cell area"');
  expect(html).toContain('export const area = Math.PI * radius ** 2;');
  expect(html).toContain('aria-label="Run cell circle, loading"');
  expect(html.match(/<main(?:\s|>)/g)).toHaveLength(1);
});

test('controls that work only once the page hydrates are unavailable in the server render', () => {
  const html = renderDraftPage();

  expect(readButtonTag(html, 'New notebook')).toContain('disabled');
  expect(readButtonTag(html, 'aria-label="Run cell circle, loading"')).toContain('disabled');
  expect(readButtonTag(html, 'aria-label="Run all, loading"')).toContain('disabled');
  const titleMenu = readButtonTag(html, 'aria-label="Circle"');
  expect(titleMenu).toContain('disabled');
  expect(titleMenu).toMatch(/\baria-haspopup="(?:true|menu)"/);
  expect(readButtonTag(html, 'Download')).toBeUndefined();
});

/*
 * Helpers.
 */

/** A browser-only title formatter catches callbacks made during server rendering. */
function renderDraftPage(): string {
  const queryClient = new QueryClient();
  queryClient.setQueryDefaults(['notebook'], {initialData: SAMPLE_OPENING});
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    onPageTitleChange: (title: string) => {
      document.title = `${title} · Draft tools`;
    }
  };

  return renderToString(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={SAMPLE_ID}>
        <DraftPage id={SAMPLE_ID} />
      </AppShell>
    </AppProvider>
  );
}

/** The opening tag of the first button whose tag or content holds `marker`. */
function readButtonTag(html: string, marker: string): string | undefined {
  const button = html.split('<button').find(part => part.split('</button>')[0]?.includes(marker));
  return button?.slice(0, button.indexOf('>'));
}
