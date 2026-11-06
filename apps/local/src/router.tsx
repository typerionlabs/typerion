import {createRouter} from '@tanstack/react-router';

import {routeTree} from '#/routeTree.gen.ts';

/*
 * Helpers.
 */

/** One router per request on the server. */
export function getRouter() {
  return createRouter({routeTree, scrollRestoration: true});
}
