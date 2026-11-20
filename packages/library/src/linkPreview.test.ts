import {expect, test} from 'vitest';

import {computeLinkPreviewHead} from '#/linkPreview.ts';

/*
 * Constants.
 */

const ORIGIN = 'https://typerion.example';

const PAGE = {title: 'Stars', summary: 'Heat.', path: '/examples/stars', card: undefined};

/*
 * Tests.
 */

test('a page reached with a query or a fragment keeps its own address as its canonical one', () => {
  const head = computeLinkPreviewHead(
    {...PAGE, path: '/examples/stars?definition=temperature#cell-2'},
    ORIGIN
  );

  expect(head.links).toEqual([{rel: 'canonical', href: `${ORIGIN}/examples/stars`}]);
  expect(head.meta).toContainEqual({property: 'og:url', content: `${ORIGIN}/examples/stars`});
});

test('a page with no trusted origin previews as nothing rather than at a relative address', () => {
  expect(computeLinkPreviewHead(PAGE, undefined)).toEqual({meta: [], links: []});
});

test('a page with no summary gives a preview no description, rather than an empty one', () => {
  const head = computeLinkPreviewHead({...PAGE, summary: ''}, ORIGIN);

  expect(head.meta.some(tag => 'property' in tag && tag.property === 'og:description')).toBe(false);
});
