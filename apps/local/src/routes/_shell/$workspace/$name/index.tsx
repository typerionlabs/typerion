import {createFileRoute, notFound, redirect} from '@tanstack/react-router';
import {LibraryPage} from '@typerionlabs/editor/app';
import {computePageTitle} from '@typerionlabs/editor/page-title';

import {PAGE_NOT_FOUND_TITLE, PageNotFound} from '#/PageNotFound.tsx';

/*
 * Constants.
 */

const MOVED_CHART_NAMES: Readonly<Record<string, true>> = {
  'chart-types': true,
  'more-chart-types': true
};
const MOVED_STATUS = 301;

/*
 * Components.
 */

/**
 * A library node's page at `/<workspace>/<name>`. An address the library doesn't hold is the app's page
 * that isn't there. The loader imports what reads the article only when it runs, since a route's loader
 * ships with every page's first load.
 */
export const Route = createFileRoute('/_shell/$workspace/$name/')({
  beforeLoad: ({params}) => {
    if (params.workspace === 'examples' && MOVED_CHART_NAMES[params.name] === true) {
      throw redirect({
        to: '/$workspace/$name',
        params: {workspace: 'examples', name: 'over-time-and-spread'},
        statusCode: MOVED_STATUS
      });
    }
  },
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
  const {workspace, name} = Route.useParams();
  return (
    <LibraryPage
      article={article}
      sandboxOrigin={sandboxOrigin}
      readRecordedTable={hash => readRecordedTable(workspace, name, hash)}
      readRecordedFigure={hash => readRecordedFigure(workspace, name, hash)}
    />
  );
}

/*
 * Helpers.
 */

/**
 * A whole table the article's record names, loaded with the library's record files only on a reader's
 * first query of it.
 * @sideEffect Loads the table's file.
 */
async function readRecordedTable(workspace: string, name: string, hash: string): Promise<string | undefined> {
  const {readLibraryRecordedTable} = await import('@typerionlabs/library/recorded-tables');
  return readLibraryRecordedTable(workspace, name, hash);
}

/**
 * A figure the article's record names, loaded with the library's record files as its frame nears the
 * screen.
 * @sideEffect Loads the figure's file.
 */
async function readRecordedFigure(
  workspace: string,
  name: string,
  hash: string
): Promise<string | undefined> {
  const {readLibraryRecordedFigure} = await import('@typerionlabs/library/recorded-figures');
  return readLibraryRecordedFigure(workspace, name, hash);
}
