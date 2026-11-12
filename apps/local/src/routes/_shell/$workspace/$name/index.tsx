import {createFileRoute, notFound} from '@tanstack/react-router';
import {LibraryPage} from '@typerionlabs/editor/app';
import {computePageTitle} from '@typerionlabs/editor/page-title';

import {PAGE_NOT_FOUND_TITLE, PageNotFound} from '#/PageNotFound.tsx';

/*
 * Components.
 */

/**
 * A library node's page at `/<workspace>/<name>`. An address the library doesn't hold is the app's page
 * that isn't there. The loader imports what reads the article only when it runs, since a route's loader
 * ships with every page's first load.
 */
export const Route = createFileRoute('/_shell/$workspace/$name/')({
  loader: async ({params}) => {
    const {readLibraryArticle} = await import('#/lib/libraryArticleRpc.ts');
    const answer = await readLibraryArticle({workspace: params.workspace, name: params.name});
    if (answer === undefined) {
      throw notFound();
    }
    return answer;
  },
  head: ({loaderData}) => ({
    meta: [{title: computePageTitle(loaderData?.article.title ?? PAGE_NOT_FOUND_TITLE)}]
  }),
  component: LibraryRoute,
  // Its own, so the page draws in the shell's place for a page rather than in place of the shell.
  notFoundComponent: PageNotFound
});

function LibraryRoute() {
  const {article, sandboxOrigin} = Route.useLoaderData();
  return <LibraryPage article={article} sandboxOrigin={sandboxOrigin} />;
}
