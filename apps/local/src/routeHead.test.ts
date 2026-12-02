import {expect, test} from 'vitest';

import {SITE_DESCRIPTION} from '#/lib/siteDescription.ts';
import {Route as RootRoute} from '#/routes/__root.tsx';
import {Route as ArticleRoute} from '#/routes/_shell/$workspace/$name/index.tsx';

/*
 * Types.
 */

type HeadMeta = readonly {
  readonly name?: string;
  readonly property?: string;
  readonly content?: string;
  readonly title?: string;
}[];

type HeadLinks = readonly {readonly rel?: string; readonly href?: string}[];

type Head = {readonly meta?: HeadMeta; readonly links?: HeadLinks};

type HeadOf = (context: never) => Head | Promise<Head>;

/*
 * Constants.
 */

const ORIGIN = 'http://127.0.0.1:5390';

const PARAMS = {workspace: 'examples', name: 'charts'};

const ARTICLE = {title: 'Charts', summary: 'One pick across chart libraries.'};

const CARD = {
  path: '/assets/charts.light-abc.webp',
  width: 1200,
  height: 630,
  type: 'image/webp',
  alt: 'The opening view of Charts'
};

/*
 * Tests.
 */

test('every page describes the site unless it has a summary of its own', async () => {
  const meta = await readMeta(RootRoute.options.head, {});

  expect(readDescriptions(meta)).toEqual([SITE_DESCRIPTION]);
});

test("an article describes itself with the summary its library card shows, and the page's title stays", async () => {
  const meta = await readMeta(ArticleRoute.options.head, {
    params: PARAMS,
    loaderData: {article: ARTICLE, origin: ORIGIN, card: CARD}
  });

  expect(readDescriptions(meta)).toEqual(['One pick across chart libraries.']);
  expect(meta).toContainEqual({title: 'Charts · Typerion'});
});

test("an article's link previews it at its own absolute address, with its card", async () => {
  const head = await readHead(ArticleRoute.options.head, {
    params: PARAMS,
    loaderData: {article: ARTICLE, origin: ORIGIN, card: CARD}
  });

  expect(head.meta?.filter(tag => tag.property !== undefined || tag.name === 'twitter:card')).toEqual([
    {property: 'og:type', content: 'article'},
    {property: 'og:title', content: 'Charts'},
    {property: 'og:description', content: 'One pick across chart libraries.'},
    {property: 'og:url', content: `${ORIGIN}/examples/charts`},
    {property: 'og:image', content: `${ORIGIN}/assets/charts.light-abc.webp`},
    {property: 'og:image:width', content: '1200'},
    {property: 'og:image:height', content: '630'},
    {property: 'og:image:type', content: 'image/webp'},
    {property: 'og:image:alt', content: 'The opening view of Charts'},
    {name: 'twitter:card', content: 'summary_large_image'}
  ]);
  expect(head.links).toEqual([{rel: 'canonical', href: `${ORIGIN}/examples/charts`}]);
});

test('an article with no card previews as text, and a page that is not there previews as nothing', async () => {
  const bare = await readMeta(ArticleRoute.options.head, {
    params: PARAMS,
    loaderData: {article: ARTICLE, origin: ORIGIN, card: undefined}
  });
  const missing = await readHead(ArticleRoute.options.head, {params: PARAMS, loaderData: undefined});

  expect(
    bare.filter(tag => tag.property?.startsWith('og:image') === true || tag.name === 'twitter:card')
  ).toEqual([]);
  expect(missing.meta?.filter(tag => tag.property !== undefined)).toEqual([]);
  expect(missing.links).toEqual([]);
  expect(readDescriptions(missing.meta ?? [])).toEqual([]);
  expect(missing.meta).toContainEqual({title: 'This page doesn’t exist · Typerion'});
});

/*
 * Helpers.
 */

async function readMeta(head: unknown, context: object): Promise<HeadMeta> {
  return (await readHead(head, context)).meta ?? [];
}

async function readHead(head: unknown, context: object): Promise<Head> {
  return (await (head as HeadOf | undefined)?.(context as never)) ?? {};
}

function readDescriptions(meta: HeadMeta): readonly (string | undefined)[] {
  return meta.filter(tag => tag.name === 'description').map(tag => tag.content);
}
