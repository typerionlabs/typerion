import {ScriptOnce, useRouterState} from '@tanstack/react-router';
import {createBrowserStore, LibraryIndex} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';
import {computePageTitle} from '@typerionlabs/editor/page-title';
import {
  computeIndexSections,
  createLibraryResolver,
  LIBRARY_NODES,
  LIBRARY_SECTIONS,
  searchLibraryNodes
} from '@typerionlabs/library';
import {parsePackageStores} from '@typerionlabs/runtime/package-stores';
import {createElement} from 'react';
import * as v from 'valibot';

import {computeSandboxOrigin} from '#/lib/origins.ts';

/*
 * Schemas.
 */

const originSchema = v.pipe(
  v.string(),
  v.check(
    text => URL.parse(text)?.origin === text,
    'It must be an origin, such as http://runtime.localhost:5392.'
  )
);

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
  return {
    store: createBrowserStore(),
    paths: {home: '/', edit: id => `/drafts/${id}/edit`, node: readLibraryPath},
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
    // The app keeps no cookies, so a sandbox at another port of its tailnet name reaches nothing of it.
    sandboxSeparation: 'port',
    packageStores: readPackageStores(),
    runtimeFilesOrigin: readRuntimeFilesOrigin(),
    resolve: createLibraryResolver(),
    searchImportableNodes: async query => searchLibraryNodes(LIBRARY_NODES, query),
    slots: {
      frontPage: createElement(LibraryIndex, {
        sections: computeIndexSections(LIBRARY_SECTIONS, LIBRARY_NODES),
        Script: ScriptOnce
      })
    }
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
  return parsePackageStores({r: address}, 'VITE_R_PACKAGE_STORE');
}

/**
 * The shared runtime files origin from `VITE_RUNTIME_FILES_ORIGIN`, or none when it is unset or empty,
 * so every notebook reads Python and R from their CDNs.
 * @throws When it isn't an origin, naming the variable.
 */
function readRuntimeFilesOrigin(): string | undefined {
  const origin = import.meta.env.VITE_RUNTIME_FILES_ORIGIN;
  if (origin === undefined || origin === '') {
    return undefined;
  }
  const parsed = v.safeParse(originSchema, origin);
  if (!parsed.success) {
    throw new Error(`VITE_RUNTIME_FILES_ORIGIN can't be used: ${parsed.issues[0].message}`);
  }
  return parsed.output;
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
