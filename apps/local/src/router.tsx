import {QueryClient} from '@tanstack/react-query';
import {createRouter} from '@tanstack/react-router';
import {NavigationPending} from '@typerionlabs/editor/app';
import {followLeavingPage} from '@typerionlabs/editor/leaving-page';
import {createScrollRestoration} from '@typerionlabs/editor/scroll-restoration';
import {NAVIGATION_PENDING_DELAY_MS, NAVIGATION_PENDING_MINIMUM_MS} from '@typerionlabs/ui';

import {createLocalHost} from '#/lib/localHost.ts';
import {PageError} from '#/PageError.tsx';
import {routeTree} from '#/routeTree.gen.ts';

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
  const host = createLocalHost((href, options) =>
    router.navigate({
      href,
      replace: options?.replace,
      resetScroll: options?.scroll === 'preserve' ? false : undefined
    })
  );
  // Every route's error page, since a route without its own takes no parent's.
  const router = createRouter({
    routeTree,
    scrollRestoration: createScrollRestoration(),
    defaultPendingComponent: NavigationPending,
    defaultPendingMs: NAVIGATION_PENDING_DELAY_MS,
    defaultPendingMinMs: NAVIGATION_PENDING_MINIMUM_MS,
    defaultErrorComponent: PageError,
    context: {queryClient, host}
  });
  return router;
}
