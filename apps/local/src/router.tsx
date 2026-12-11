import {QueryClient} from '@tanstack/react-query';
import {createRouter} from '@tanstack/react-router';
import {NavigationPending} from '@typerionlabs/editor/app';
import {followLeavingPage} from '@typerionlabs/editor/leaving-page';
import {createScrollRestoration} from '@typerionlabs/editor/scroll-restoration';
import {NAVIGATION_PENDING_DELAY_MS, NAVIGATION_PENDING_MINIMUM_MS} from '@typerionlabs/ui';

import {createLocalHost, createLocalStores} from '#/lib/localHost.ts';
import {PageError} from '#/PageError.tsx';
import {routeTree} from '#/routeTree.gen.ts';
import type {NotebookFolderMount} from '#/server/folderRequests.ts';

/*
 * Helpers.
 */

/** One router per request on the server, with its own query cache and editor host. */
export function getRouter() {
  // Once per page, so a route module that fails as the reader leaves never reloads over their navigation.
  if (typeof window !== 'undefined') {
    followLeavingPage();
  }
  const queryClient = new QueryClient();
  const stores = createLocalStores();
  const host = createLocalHost(
    (href, options) =>
      router.navigate({
        href,
        replace: options?.replace,
        resetScroll: options?.scroll === 'preserve' ? false : undefined
      }),
    stores,
    () => readFolderMount(router.state.matches[0]?.loaderData)
  );
  // Every route's error page, since a route without its own takes no parent's.
  const router = createRouter({
    routeTree,
    scrollRestoration: createScrollRestoration(),
    defaultPendingComponent: NavigationPending,
    defaultPendingMs: NAVIGATION_PENDING_DELAY_MS,
    defaultPendingMinMs: NAVIGATION_PENDING_MINIMUM_MS,
    defaultErrorComponent: PageError,
    context: {queryClient, host, stores}
  });
  return router;
}

/** The folder the root loader found, which stays for the page's life, since the command serves one folder. */
function readFolderMount(rootData: unknown): NotebookFolderMount | undefined {
  return (rootData as {readonly folder?: NotebookFolderMount} | undefined)?.folder;
}
