import {ScriptOnce, useRouterState} from '@tanstack/react-router';
import {createBrowserStore} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';
import {createLibraryResolver} from '@typerionlabs/library';
import {isBaseAddress} from '@typerionlabs/runtime/schemas';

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
    packageStores: readPackageStores(),
    resolve: createLibraryResolver()
  };
}

/**
 * The R package store from `VITE_R_PACKAGE_STORE`, or none when it is unset or empty.
 * @throws When it isn't a base address, naming the variable.
 */
function readPackageStores(): EditorHost['packageStores'] {
  const address = import.meta.env.VITE_R_PACKAGE_STORE;
  if (address === undefined || address === '') {
    return undefined;
  }
  if (!isBaseAddress(address)) {
    throw new Error(
      'VITE_R_PACKAGE_STORE must be an https address, or http on a loopback host, with no credentials, query or fragment.'
    );
  }
  return {r: address};
}

function usePathname(): string {
  return useRouterState({select: state => state.location.pathname});
}
