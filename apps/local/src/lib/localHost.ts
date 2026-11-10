import {ScriptOnce, useRouterState} from '@tanstack/react-router';
import {createBrowserStore} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';

import {computeSandboxOrigin} from '#/lib/origins.ts';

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
    usePathname,
    Script: ScriptOnce,
    sandboxOrigin: notebookId => computeSandboxOrigin(notebookId, new URL(window.location.href)),
    // The app keeps no cookies, so a sandbox at another port of its tailnet name reaches nothing of it.
    sandboxSeparation: 'port',
    // Libraries and other notebooks aren't served locally, so every `typerion:` import is missing.
    resolve: () => Promise.resolve({kind: 'missing'})
  };
}

function usePathname(): string {
  return useRouterState({select: state => state.location.pathname});
}
