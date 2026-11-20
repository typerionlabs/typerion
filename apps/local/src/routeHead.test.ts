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

type HeadOf = (context: never) => {readonly meta?: HeadMeta} | Promise<{readonly meta?: HeadMeta}>;

/*
 * Tests.
 */

test('every page describes the site unless it has a summary of its own', async () => {
  const meta = await readMeta(RootRoute.options.head, {});

  expect(readDescriptions(meta)).toEqual([SITE_DESCRIPTION]);
});

test("an article describes itself with the summary its library card shows, and the page's title stays", async () => {
  const meta = await readMeta(ArticleRoute.options.head, {
    loaderData: {article: {title: 'Charts', summary: 'One pick across chart libraries.'}, previewMeta: []}
  });

  expect(readDescriptions(meta)).toEqual(['One pick across chart libraries.']);
  expect(meta).toContainEqual({title: 'Charts · Typerion'});
});

test("an article's link previews with the card its answer names", async () => {
  const card = [
    {property: 'og:image', content: 'https://typerion.example/assets/charts.light-abc.webp'},
    {property: 'og:image:alt', content: 'The opening view of Charts'},
    {name: 'twitter:card', content: 'summary_large_image'}
  ];
  const article = {title: 'Charts', summary: 'One pick across chart libraries.'};

  expect(await readMeta(ArticleRoute.options.head, {loaderData: {article, previewMeta: card}})).toEqual(
    expect.arrayContaining(card)
  );
});

test('a page that is not there leaves the site description to stand', async () => {
  const meta = await readMeta(ArticleRoute.options.head, {loaderData: undefined});

  expect(readDescriptions(meta)).toEqual([]);
});

/*
 * Helpers.
 */

async function readMeta(head: unknown, context: object): Promise<HeadMeta> {
  return (await (head as HeadOf | undefined)?.(context as never))?.meta ?? [];
}

function readDescriptions(meta: HeadMeta): readonly (string | undefined)[] {
  return meta.filter(tag => tag.name === 'description').map(tag => tag.content);
}
