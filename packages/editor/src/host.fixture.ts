import {configureStore, createAction} from '@reduxjs/toolkit';
import {BROWSER_HOLDS_NO_FILES} from '@typerionlabs/runtime';
import {createElement, useSyncExternalStore} from 'react';

import type {EditorHost, NotebookOpening, NotebookStore} from '#/types/host.ts';

/*
 * Constants.
 */

const MEMORY_ORIGIN = 'http://memory.localhost';
const pathnameChanged = createAction<string>('memoryHost/pathnameChanged');

const SAMPLE_TEXT = `---
typerion: 1
title: 'Circle'
summary: ''
---

\`\`\`ts {#circle}
export const radius = 2;
\`\`\`

\`\`\`ts {#area}
import {radius} from 'cell:circle';

export const area = Math.PI * radius ** 2;
\`\`\`
`;

export const SAMPLE_ID = 'sample';

/** A host search that knows no notebooks, as a host with no catalogue answers. */
export const searchNoNodes: EditorHost['searchImportableNodes'] = async () => [];

/** A second notebook, of one cell, for a page that moves between notebooks. */
export const OTHER_ID = 'other';

const OTHER_TEXT = `---
typerion: 1
title: 'Other'
summary: ''
---

\`\`\`ts {#other}
export const other = 1;
\`\`\`
`;

export const SAMPLE_OPENING: NotebookOpening = {
  id: SAMPLE_ID,
  text: SAMPLE_TEXT,
  savedText: SAMPLE_TEXT,
  version: '1',
  conflict: undefined,
  journals: []
};

/*
 * Store.
 */

/** A host over notebooks kept in memory, for a page that must not touch a browser's storage. */
export function createMemoryHost(options: {
  readonly sandboxOrigin: string;
  /** More notebooks to keep, by id, beside the sample and the other. */
  readonly notebooks?: Readonly<Record<string, string>>;
  /** Published notebooks to import, which are missing without it. */
  readonly resolve?: EditorHost['resolve'];
  /** The notebooks an import may name, which are none without it. */
  readonly searchImportableNodes?: EditorHost['searchImportableNodes'];
}): EditorHost {
  const route = configureStore({
    reducer: (pathname = '/', action) => (pathnameChanged.match(action) ? action.payload : pathname)
  });
  const subscribeToPathname = (onChange: () => void): (() => void) => route.subscribe(onChange);
  const readPathname = (): string => new URL(route.getState(), MEMORY_ORIGIN).pathname;
  const readHash = (): string => new URL(route.getState(), MEMORY_ORIGIN).hash.slice(1);
  return {
    store: createMemoryStore(options.notebooks ?? {}),
    paths: {home: '/', edit: id => `/drafts/${id}/edit`},
    navigate: href => {
      route.dispatch(pathnameChanged(href));
    },
    usePathname: () => useSyncExternalStore(subscribeToPathname, readPathname, readPathname),
    useHash: () => useSyncExternalStore(subscribeToPathname, readHash, readHash),
    Script: ({children}) => createElement('script', {dangerouslySetInnerHTML: {__html: children}}),
    sandboxOrigin: () => options.sandboxOrigin,
    resolve: options.resolve ?? (() => Promise.resolve({kind: 'missing'})),
    searchImportableNodes: options.searchImportableNodes ?? searchNoNodes
  };
}

/*
 * Helpers.
 */

function createMemoryStore(notebooks: Readonly<Record<string, string>>): NotebookStore {
  const texts = new Map([
    [SAMPLE_ID, {text: SAMPLE_TEXT, version: 1}],
    [OTHER_ID, {text: OTHER_TEXT, version: 1}],
    ...Object.entries(notebooks).map(([id, text]) => [id, {text, version: 1}] as const)
  ]);
  return {
    list: () => Promise.resolve([...texts.keys()].map(id => ({id, title: id, editedAt: 0}))),
    readKeptList: () => [],
    subscribe: () => () => undefined,
    create: () => Promise.reject(new Error('The sample host keeps no new notebooks.')),
    open: read,
    readSaved: read,
    save: (id, text, over) => {
      const kept = texts.get(id);
      if (kept?.text === text) {
        return Promise.resolve({kind: 'saved', version: String(kept.version)});
      }
      if (kept === undefined || String(kept.version) !== over) {
        return Promise.resolve({kind: 'conflict', current: String(kept?.version)});
      }
      texts.set(id, {text, version: kept.version + 1});
      return Promise.resolve({kind: 'saved', version: String(kept.version + 1)});
    },
    journal: () => undefined,
    dropJournal: () => undefined,
    remove: (id, options) => {
      const kept = texts.get(id);
      if (kept !== undefined && options?.over !== undefined && String(kept.version) !== options.over) {
        return Promise.resolve({kind: 'changed', version: String(kept.version)});
      }
      texts.delete(id);
      return Promise.resolve({kind: 'removed'});
    },
    readFile: () => Promise.resolve({kind: 'refused', message: BROWSER_HOLDS_NO_FILES})
  };

  function read(id: string): Promise<NotebookOpening | undefined> {
    const kept = texts.get(id);
    return Promise.resolve(
      kept === undefined
        ? undefined
        : {...SAMPLE_OPENING, id, text: kept.text, savedText: kept.text, version: String(kept.version)}
    );
  }
}
