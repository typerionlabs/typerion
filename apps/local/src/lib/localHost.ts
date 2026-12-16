import {ScriptOnce, useRouterState} from '@tanstack/react-router';
import {createBrowserStore} from '@typerionlabs/editor/app';
import type {EditorHost, NotebookGroup, NotebookStore} from '@typerionlabs/editor/app';
import {computePageTitle} from '@typerionlabs/editor/page-title';
import {createLibraryResolver, LIBRARY_NODES, searchLibraryNodes} from '@typerionlabs/library';
import {parsePackageStores} from '@typerionlabs/runtime/package-stores';
import {folderGlyph, windowGlyph} from '@typerionlabs/ui';
import * as v from 'valibot';

import {computeFolderSandboxLabel, createFolderStore} from '#/lib/folderStore.ts';
import type {FolderStore} from '#/lib/folderStore.ts';
import {APP_HOSTNAME, computeRuntimeFilesOrigin, computeSandboxOrigin, readPort} from '#/lib/origins.ts';
import type {NotebookFolderMount} from '#/server/folderRequests.ts';

/*
 * Types.
 */

/** The app's two stores: drafts in this browser, and the folder the command serves, when it has one. */
export type LocalStores = {readonly browser: NotebookStore; readonly folder: FolderStore};

/*
 * Constants.
 */

/** Names the runtime files origin the app's own server runs beside it, found from the app's port. */
const BESIDE_APP = 'beside-app';

const DRAFTS_PATH = '/drafts/';

const FILES_PATH = '/files/';

/** Fills an empty folder's group, so it reads as empty instead of as a heading with nothing under it. */
const EMPTY_FOLDER_LIST = 'No notebooks.';

/** A file deleted from the folder goes to the system's trash, where it can be put back. */
const FOLDER_DELETION_CONSEQUENCE = 'Its file moves to the trash.';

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
 * beside the app. With a folder, its notebooks are listed after the browser's drafts, and new notebooks
 * are made in it, as an account's are where one is signed in. Nothing here touches the browser until a
 * call, so it's made while a page server-renders.
 */
export function createLocalHost(
  navigate: EditorHost['navigate'],
  stores: LocalStores = createLocalStores(),
  readFolder: () => NotebookFolderMount | undefined = () => undefined
): EditorHost {
  const browserGroup: NotebookGroup = {
    key: 'browser',
    label: 'Browser',
    glyph: windowGlyph,
    store: stores.browser,
    edit: computeDraftPath,
    ownerKey: undefined,
    hideWhenEmpty: true
  };
  return {
    get store() {
      return readFolder() === undefined ? stores.browser : stores.folder;
    },
    get notebookGroups() {
      const folder = readFolder();
      if (folder === undefined) {
        return [browserGroup];
      }
      return [
        browserGroup,
        {
          key: 'folder',
          label: folder.name,
          labelDescription: folder.path,
          glyph: folderGlyph,
          store: stores.folder,
          edit: computeFilePath,
          ownerKey: undefined,
          initialNotebooks: folder.notebooks,
          emptyMessage: EMPTY_FOLDER_LIST
        }
      ];
    },
    paths: {
      home: '/',
      about: '/about',
      edit: id => (readFolder() === undefined ? computeDraftPath(id) : computeFilePath(id)),
      node: readLibraryPath
    },
    navigate,
    usePathname,
    useHash,
    // The server names only the pages it knows. A draft's
    // name lives in this browser, so the tab follows it here.
    onPageTitleChange: title => {
      document.title = computePageTitle(title);
    },
    Script: ScriptOnce,
    slots: {
      notebookDeletionConsequence: (_notebook, store) =>
        store === stores.folder ? FOLDER_DELETION_CONSEQUENCE : undefined
    },
    sandboxOrigin: (notebookId, store) =>
      computeSandboxOrigin(
        store === stores.folder ? computeFolderSandboxLabel(notebookId) : notebookId,
        new URL(window.location.href)
      ),
    sandboxSeparation: readSandboxSeparation(),
    packageStores: readPackageStores(),
    runtimeFilesOrigin: readRuntimeFilesOrigin(),
    resolve: createLibraryResolver(),
    searchImportableNodes: async query => searchLibraryNodes(LIBRARY_NODES, query)
  };
}

/** Both stores, neither touching anything until a call. */
export function createLocalStores(): LocalStores {
  return {browser: createBrowserStore(), folder: createFolderStore()};
}

/** A folder notebook's page, at its file's path, each part as its own address segment. */
function computeFilePath(id: string): string {
  return `${FILES_PATH}${id.split('/').map(encodeURIComponent).join('/')}`;
}

function computeDraftPath(id: string): string {
  return `${DRAFTS_PATH}${id}/edit`;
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
