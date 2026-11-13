import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {PageHeading} from '#/PageHeading.tsx';

/*
 * Tests.
 */

test('a notebook preview keeps its empty description before hydration', () => {
  const html = renderToString(<PageHeading title="Orbits" lede="" lines="fields" />);
  expect(html).toMatch(/<p\b/);
});

test('an ordinary page omits an empty description', () => {
  const html = renderToString(<PageHeading title="Orbits" lede="" />);
  expect(html).not.toMatch(/<p\b/);
});
