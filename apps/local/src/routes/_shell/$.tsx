import {createFileRoute, notFound} from '@tanstack/react-router';
import {computePageTitle} from '@typerionlabs/editor/page-title';

import {PAGE_NOT_FOUND_TITLE, PageNotFound} from '#/PageNotFound.tsx';

/*
 * Components.
 */

/** Any address no page answers, inside the shell, and answered with a 404. */
export const Route = createFileRoute('/_shell/$')({
  head: () => ({meta: [{title: computePageTitle(PAGE_NOT_FOUND_TITLE)}]}),
  loader: () => {
    throw notFound();
  },
  component: PageNotFound,
  // Its own, so the page draws in the shell's place for a page rather than in place of the shell.
  notFoundComponent: PageNotFound
});
