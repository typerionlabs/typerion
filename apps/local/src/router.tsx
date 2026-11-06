import {QueryClient} from '@tanstack/react-query';
import {createRouter} from '@tanstack/react-router';

import {createLocalHost} from '#/lib/localHost.ts';
import {PageError} from '#/PageError.tsx';
import {routeTree} from '#/routeTree.gen.ts';

/*
 * Helpers.
 */

/** One router per request on the server, with its own query cache and editor host. */
export function getRouter() {
  const queryClient = new QueryClient();
  const host = createLocalHost((href, options) => void router.navigate({href, replace: options?.replace}));
  // Every route's error page, since a route without its own takes no parent's.
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    defaultErrorComponent: PageError,
    context: {queryClient, host}
  });
  return router;
}
