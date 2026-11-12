import {ScriptOnce, useRouterState} from '@tanstack/react-router';
import {createBrowserStore, LibraryIndex} from '@typerionlabs/editor/app';
import type {EditorHost, ImportableSpecifier, IndexSection} from '@typerionlabs/editor/app';
import {computePageTitle} from '@typerionlabs/editor/page-title';
import {createLibraryResolver, LIBRARY_NODES, LIBRARY_SECTIONS} from '@typerionlabs/library';
import type {LibraryNode, LibrarySection} from '@typerionlabs/library';
import {parsePackageStores} from '@typerionlabs/runtime/schemas';
import {createElement} from 'react';

import {computeSandboxOrigin} from '#/lib/origins.ts';

/*
 * Constants.
 */

/** The scheme every library specifier starts with. */
const NODE_SCHEME = 'typerion';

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
    resolve: createLibraryResolver(),
    searchImportableNodes: async query => searchLibraryNodes(LIBRARY_NODES, query),
    slots: {
      frontPage: createElement(LibraryIndex, {
        sections: computeIndexSections(LIBRARY_SECTIONS, LIBRARY_NODES)
      })
    }
  };
}

/** The library's sections as the front page lists them, each node a card at its own address. */
export function computeIndexSections(
  sections: readonly {readonly section: LibrarySection; readonly heading: string}[],
  nodes: readonly LibraryNode[]
): readonly IndexSection[] {
  return sections.map(({section, heading}) => ({
    heading,
    cards: nodes
      .filter(node => node.section === section)
      .map(node => ({href: `/${node.workspace}/${node.name}`, title: node.title, summary: node.summary}))
  }));
}

/**
 * The library's nodes an import being typed could name, by the PoC's rule: those the text begins, or all
 * of them once it begins `typerion`, for the editor's list to narrow as more is typed.
 */
export function searchLibraryNodes(
  nodes: readonly LibraryNode[],
  query: string
): readonly ImportableSpecifier[] {
  return nodes
    .map(node => ({specifier: `${NODE_SCHEME}:${node.workspace}/${node.name}`, detail: node.title}))
    .filter(entry => entry.specifier.startsWith(query) || query.startsWith(NODE_SCHEME));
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

function usePathname(): string {
  return useRouterState({select: state => state.location.pathname});
}
