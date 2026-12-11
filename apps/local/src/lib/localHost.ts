import {ScriptOnce, useRouterState} from '@tanstack/react-router';
import {createBrowserStore} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';
import {computePageTitle} from '@typerionlabs/editor/page-title';
import {createLibraryResolver, LIBRARY_NODES, searchLibraryNodes} from '@typerionlabs/library';
import {parsePackageStores} from '@typerionlabs/runtime/package-stores';
import {windowGlyph} from '@typerionlabs/ui';
import * as v from 'valibot';

import {APP_HOSTNAME, computeRuntimeFilesOrigin, computeSandboxOrigin, readPort} from '#/lib/origins.ts';

/*
 * Constants.
 */

/** Names the runtime files origin the app's own server runs beside it, found from the app's port. */
const BESIDE_APP = 'beside-app';

/*
 * Schemas.
 */

const originSchema = v.pipe(
  v.string(),
  v.check(
    text => URL.parse(text)?.origin === text,
    'It must be an origin, such as http://runtime.localhost:5392, or beside-app.'
  )
);

const sandboxSeparationSchema = v.optional(v.picklist(['host', 'cookie-free-port']), 'host');

/*
 * Hooks.
 */

function usePathname(): string {
  return useRouterState({select: state => state.location.pathname});
}

function useHash(): string {
  return useRouterState({select: state => state.location.hash});
}

/*
 * Helpers.
 */

/**
 * The editor's host on this machine: drafts in this browser's storage, and each notebook's sandbox
 * beside the app. Nothing here touches the browser until a call, so it's made while a page
 * server-renders.
 */
export function createLocalHost(navigate: EditorHost['navigate']): EditorHost {
  const store = createBrowserStore();
  const edit = (id: string) => `/drafts/${id}/edit`;
  return {
    store,
    notebookGroups: [
      {
        key: 'browser',
        label: 'Browser',
        glyph: windowGlyph,
        store,
        edit,
        ownerKey: undefined,
        hideWhenEmpty: true
      }
    ],
    paths: {home: '/', about: '/about', edit, node: readLibraryPath},
    navigate,
    usePathname,
    useHash,
    // The server names only the pages it knows. A draft's
    // name lives in this browser, so the tab follows it here.
    onPageTitleChange: title => {
      document.title = computePageTitle(title);
    },
    Script: ScriptOnce,
    sandboxOrigin: notebookId => computeSandboxOrigin(notebookId, new URL(window.location.href)),
    sandboxSeparation: readSandboxSeparation(),
    packageStores: readPackageStores(),
    runtimeFilesOrigin: readRuntimeFilesOrigin(),
    resolve: createLibraryResolver(),
    searchImportableNodes: async query => searchLibraryNodes(LIBRARY_NODES, query)
  };
}

/** @throws When `VITE_SANDBOX_SEPARATION` names an unsupported isolation mode. */
function readSandboxSeparation(): EditorHost['sandboxSeparation'] {
  const setting = import.meta.env.VITE_SANDBOX_SEPARATION;
  const parsed = v.safeParse(sandboxSeparationSchema, setting === '' ? undefined : setting);
  if (!parsed.success) {
    throw new Error(`VITE_SANDBOX_SEPARATION can't be used: ${parsed.issues[0].message}`);
  }
  return parsed.output;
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
  return parsePackageStores({r: address}, 'VITE_R_PACKAGE_STORE');
}

/**
 * The shared runtime files origin from `VITE_RUNTIME_FILES_ORIGIN`, or none when it is unset or empty,
 * so every notebook reads Python and R from their CDNs. `beside-app` names the one two ports after the
 * app's, read from this page's address, and none while a page server-renders or on another name.
 * @throws When it isn't an origin or `beside-app`, naming the variable.
 */
function readRuntimeFilesOrigin(): string | undefined {
  const origin = import.meta.env.VITE_RUNTIME_FILES_ORIGIN;
  if (origin === undefined || origin === '') {
    return undefined;
  }
  if (origin === BESIDE_APP) {
    return readRuntimeFilesOriginBesideApp();
  }
  const parsed = v.safeParse(originSchema, origin);
  if (!parsed.success) {
    throw new Error(`VITE_RUNTIME_FILES_ORIGIN can't be used: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/** Only the app's own loopback name has the origin beside it. A server render has no address yet. */
function readRuntimeFilesOriginBesideApp(): string | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  const appUrl = new URL(window.location.href);
  return appUrl.hostname === APP_HOSTNAME ? computeRuntimeFilesOrigin(readPort(appUrl)) : undefined;
}

/**
 * A library node's page, where this app shows it, or `undefined` for a node the library doesn't hold. A
 * notebook's page names the definition asked for, which its article shows. A constants set's page lists
 * every constant, so it opens at its top.
 */
function readLibraryPath(specifier: string, name: string | undefined): string | undefined {
  const node = LIBRARY_NODES.find(entry => `typerion:${entry.workspace}/${entry.name}` === specifier);
  if (node === undefined) {
    return undefined;
  }
  const path = `/${node.workspace}/${node.name}`;
  if (node.kind === 'constants' || name === undefined) {
    return path;
  }
  return `${path}?${new URLSearchParams({definition: name})}`;
}
