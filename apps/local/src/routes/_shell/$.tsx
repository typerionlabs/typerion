import {createFileRoute, notFound} from '@tanstack/react-router';

import {PageNotFound} from '#/PageNotFound.tsx';

/*
 * Components.
 */

/** Any address no page answers, inside the shell, and answered with a 404. */
export const Route = createFileRoute('/_shell/$')({
  loader: () => {
    throw notFound();
  },
  component: PageNotFound,
  // Its own, so the page draws in the shell's place for a page rather than in place of the shell.
  notFoundComponent: PageNotFound
});
