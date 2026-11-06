import {createBrowserStore} from '@typerionlabs/editor';
import type {EditorHost} from '@typerionlabs/editor';

import {computeSandboxOrigin, readPort} from '#/lib/origins.ts';

/*
 * Helpers.
 */

/**
 * The editor's host on this machine: drafts in this browser's storage, and each notebook's sandbox
 * beside the app. Nothing here touches the browser until a call, so it's made while a page
 * server-renders.
 */
export function createLocalHost(navigate: EditorHost['navigate']): EditorHost {
  return {
    store: createBrowserStore(),
    paths: {home: '/', edit: id => `/drafts/${id}/edit`},
    navigate,
    sandboxOrigin: notebookId => computeSandboxOrigin(notebookId, readPort(new URL(window.location.href))),
    // Libraries and other notebooks aren't served locally, so every `typerion:` import is missing.
    resolve: () => Promise.resolve({kind: 'missing'})
  };
}
