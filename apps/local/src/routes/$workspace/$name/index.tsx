import {createFileRoute, notFound} from '@tanstack/react-router';

import {LibraryPage} from '#/LibraryPage.tsx';

/*
 * Components.
 */

/**
 * A library node's page at `/<workspace>/<name>`. An address the library doesn't hold is the app's page
 * that isn't there. The loader imports what reads the article only when it runs, since a route's loader
 * ships with every page's first load.
 */
export const Route = createFileRoute('/$workspace/$name/')({
  loader: async ({params}) => {
    const {readLibraryArticle} = await import('#/lib/libraryArticleRpc.ts');
    const answer = await readLibraryArticle({workspace: params.workspace, name: params.name});
    if (answer === undefined) {
      throw notFound();
    }
    return answer;
  },
  head: ({loaderData}) => ({meta: loaderData === undefined ? [] : [{title: loaderData.article.title}]}),
  component: LibraryRoute
});

function LibraryRoute() {
  const {workspace, name} = Route.useParams();
  return <LibraryPage workspace={workspace} name={name} answer={Route.useLoaderData()} />;
}
