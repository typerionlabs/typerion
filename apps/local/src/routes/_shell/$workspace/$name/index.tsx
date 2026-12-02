import {createFileRoute, notFound, redirect} from '@tanstack/react-router';
import {LibraryPage, PagePath} from '@typerionlabs/editor/app';
import type {LibraryPageArticle} from '@typerionlabs/editor/app';
import {NODE_NOT_FOUND_TITLE} from '@typerionlabs/editor/node-not-found';
import {computePageTitle} from '@typerionlabs/editor/page-title';
import type {ReaderBuildRecord} from '@typerionlabs/editor/schemas';
import {computeLinkPreviewHead} from '@typerionlabs/library/link-preview';

import {NodeNotFound} from '#/PageNotFound.tsx';
import {readLibrarySearch} from '#/schemas/librarySearch.ts';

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
  validateSearch: readLibrarySearch,
  beforeLoad: ({params}) => {
    if (params.workspace === 'examples' && MOVED_CHART_NAMES[params.name] === true) {
      throw redirect({
        to: '/$workspace/$name',
        params: {workspace: 'examples', name: 'over-time-and-spread'},
        statusCode: MOVED_STATUS
      });
    }
  },
  // The search is read here, not as a loader dependency, so dropping the name once it's shown keeps the
  // article as loaded.
  loader: async ({params, location}) => {
    const {readLibraryArticle} = await import('#/lib/libraryArticleRpc.ts');
    const {definition} = readLibrarySearch(location.search);
    const answer = await readLibraryArticle({workspace: params.workspace, name: params.name, definition});
    if (answer === undefined) {
      throw notFound();
    }
    return {...answer, images: await readArticleImages(answer.article, params.workspace, params.name)};
  },
  head: ({params, loaderData}) => {
    const preview = computeLinkPreviewHead(
      {
        title: loaderData?.article.title ?? '',
        summary: loaderData?.article.summary ?? '',
        path: `/${params.workspace}/${params.name}`,
        card: loaderData?.card
      },
      loaderData?.origin
    );
    return {
      meta: [
        {title: computePageTitle(loaderData?.article.title ?? NODE_NOT_FOUND_TITLE)},
        // The summary the library's card shows. Absent, the site's own description stands.
        ...(loaderData === undefined ? [] : [{name: 'description', content: loaderData.article.summary}]),
        ...preview.meta
      ],
      links: preview.links
    };
  },
  component: LibraryRoute,
  // Its own, so the page draws in the shell's place for a page rather than in place of the shell.
  notFoundComponent: LibraryNotFound
});

function LibraryRoute() {
  const {article, sandboxOrigin, linked, images} = Route.useLoaderData();
  const {workspace, name} = Route.useParams();
  const navigate = Route.useNavigate();
  // Once shown, the address trades the name for the cell's anchor, so a reload returns to the cell
  // without marking it again. The loader reads no search, so the article stays as it is.
  const showDefinition = (cellAnchor: string | undefined): void =>
    void navigate({
      search: {},
      hash: cellAnchor,
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false
    });
  return (
    <LibraryPage
      article={article}
      path={
        <PagePath
          href={article.kind === 'constants' ? '/#constants' : '/#articles'}
          label={article.kind === 'constants' ? 'Constants' : 'Examples'}
          title={article.title}
        />
      }
      sandboxOrigin={sandboxOrigin}
      readRecordedTable={hash => readRecordedTable(workspace, name, hash)}
      readRecordedFigure={hash => readRecordedFigure(workspace, name, hash)}
      recordedFigureImageURL={hash => images[hash]}
      linkedDefinition={linked === undefined ? undefined : {...linked, onShown: showDefinition}}
    />
  );
}

/** An address the library holds nothing at, named on its page. */
function LibraryNotFound() {
  const {workspace, name} = Route.useParams();
  return <NodeNotFound address={`${workspace}/${name}`} />;
}

/*
 * Helpers.
 */

/**
 * Only this article's image URLs travel with its loader data. The library-wide index stays outside
 * hydration, while saved pictures remain available on the first paint.
 * @sideEffect Loads the image URL index.
 */
async function readArticleImages(
  article: LibraryPageArticle,
  workspace: string,
  name: string
): Promise<Readonly<Record<string, string>>> {
  const images: Record<string, string> = {};
  if (article.kind !== 'notebook' || article.reading.kind !== 'read') {
    return images;
  }
  const hashes = listRecordedImageHashes(article.reading.record);
  if (hashes.size === 0) {
    return images;
  }
  const {computeLibraryRecordedImageURL} = await import('@typerionlabs/library/recorded-images');
  for (const hash of hashes) {
    const url = computeLibraryRecordedImageURL(workspace, name, hash);
    if (url !== undefined) {
      images[hash] = url;
    }
  }
  return images;
}

/** SVG image hashes differ from the figure JSON hashes in the same record. */
function listRecordedImageHashes(record: ReaderBuildRecord | undefined): ReadonlySet<string> {
  const hashes = new Set<string>();
  for (const [, cell] of record?.cells ?? []) {
    if (cell.viewImage !== undefined) {
      hashes.add(cell.viewImage.hash);
    }
    if (cell.status === 'finished' && cell.display?.kind === 'figure' && cell.display.image !== undefined) {
      hashes.add(cell.display.image.hash);
    }
  }
  return hashes;
}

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
