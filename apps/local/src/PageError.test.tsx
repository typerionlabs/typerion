import type * as ReactModule from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, expect, test, vi} from 'vitest';

import {PageError} from '#/PageError.tsx';

/*
 * Constants.
 */

const leaving = vi.hoisted(() => ({isLeaving: false}));

const ERROR = new Error('The notebook list failed to load.');

vi.mock('@typerionlabs/editor/leaving-page', () => ({
  checkIsLeaving: () => leaving.isLeaving,
  subscribeLeaving: () => () => {}
}));

// The client's snapshot, which a server render never reads, so each render sees the page as a browser would.
vi.mock('react', async original => ({
  ...(await original<typeof ReactModule>()),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => boolean) => getSnapshot()
}));

vi.mock('@typerionlabs/editor/app', () => ({
  AppShell: ({children}: {children: ReactModule.ReactNode}) => <div>{children}</div>,
  PageFrame: ({heading, children}: {heading: ReactModule.ReactNode; children: ReactModule.ReactNode}) => (
    <section>
      {heading}
      {children}
    </section>
  ),
  PageHeading: ({title}: {title: string}) => <h1>{title}</h1>
}));

/*
 * Tests.
 */

beforeEach(() => {
  leaving.isLeaving = false;
});

test('a page that fails as the reader leaves shows nothing, since the browser stopped its load', () => {
  leaving.isLeaving = true;

  expect(renderPageError()).toBe('');
});

test('a reader who stays, after a download or a cancelled prompt, sees a real failure once they act again', () => {
  leaving.isLeaving = true;
  expect(renderPageError()).toBe('');

  leaving.isLeaving = false;
  expect(renderPageError()).toContain('The notebook list failed to load.');
});

/*
 * Helpers.
 */

function renderPageError(): string {
  return renderToStaticMarkup(<PageError error={ERROR} reset={() => {}} info={undefined} />);
}
