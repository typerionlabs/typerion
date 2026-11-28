import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {Button} from '@typerionlabs/ui';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test} from 'vitest';

import {AppProvider} from '#/AppProvider.tsx';
import {DraftPending} from '#/DraftPending.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {computeDraftHeadingKey} from '#/lib/draftHeading.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const TITLE = 'A remembered notebook';
const SOURCE = 'export const answer = 43;';

/*
 * Tests.
 */

test.each(['cached', 'missing'] as const)(
  'a streamed pending page reveals its heading with %s cells only after restoring the snapshot',
  snapshot => {
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const store = {...base.store, draftSnapshotKey: 'pending-paint-test'};
    const host: EditorHost = {
      ...base,
      store,
      usePathname: () => base.paths.edit(SAMPLE_ID),
      notebookGroups: [
        {
          key: 'local',
          label: 'Notebooks',
          store,
          edit: base.paths.edit,
          ownerKey: undefined,
          initialNotebooks: [{id: SAMPLE_ID, title: TITLE, editedAt: 0}]
        }
      ]
    };
    const key = computeDraftHeadingKey(store, SAMPLE_ID)!;
    const query = new QueryClient();
    const container = document.createElement('div');
    onTestFinished(() => {
      container.remove();
      query.clear();
      sessionStorage.removeItem(key);
      sessionStorage.removeItem(`${key}:cells`);
    });
    container.innerHTML = renderToString(
      <AppProvider host={host} queryClient={query}>
        <Button size="sm" data-status-action>
          Retry runtime
        </Button>
        <DraftPending notebookId={SAMPLE_ID} store={store} />
      </AppProvider>
    );
    const restoration = container.querySelector('script');
    if (restoration === null) {
      throw new Error('The pending page has no snapshot-restoring script.');
    }
    const source = restoration.textContent;
    restoration.remove();
    document.body.append(container);
    const heading = container.querySelector('h1')!;
    expect(heading.textContent).toBe(TITLE);
    expect(heading.checkVisibility({visibilityProperty: true})).toBe(false);
    if (snapshot === 'cached') {
      sessionStorage.setItem(key, JSON.stringify({title: TITLE, summary: ''}));
      sessionStorage.setItem(
        `${key}:cells`,
        `<div><div><p>No type errors</p></div><article>${SOURCE}</article></div>`
      );
    }
    const script = document.createElement('script');
    script.textContent = source;
    container.append(script);
    expect(heading.checkVisibility({visibilityProperty: true})).toBe(true);
    const cells = container.querySelector('[data-pending-cells]')!;
    const placeholders = cells.nextElementSibling!;
    if (snapshot === 'cached') {
      expect(cells.querySelector('article')?.textContent).toBe(SOURCE);
      const row = cells.firstElementChild!.firstElementChild!;
      const action = container.querySelector('[data-status-action]')!;
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        action.getBoundingClientRect().height
      );
      expect(placeholders.checkVisibility({visibilityProperty: true})).toBe(false);
    } else {
      expect(placeholders.checkVisibility({visibilityProperty: true})).toBe(true);
    }
  }
);
