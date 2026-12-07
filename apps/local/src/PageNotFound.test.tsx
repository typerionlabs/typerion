import type * as ReactModule from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, test, vi} from 'vitest';

import {NodeNotFound, PageNotFound} from '#/PageNotFound.tsx';

/*
 * Constants.
 */

vi.mock('@typerionlabs/editor/app', () => ({
  PageFrame: ({heading, children}: {heading: ReactModule.ReactNode; children: ReactModule.ReactNode}) => (
    <section>
      {heading}
      {children}
    </section>
  ),
  PageHeading: ({title}: {title: string}) => <h1>{title}</h1>
}));

/*
 * Tests.
 */

test('a library address that holds nothing names the address, under the library’s own heading', () => {
  const html = renderToStaticMarkup(<NodeNotFound address="examples/tides" />);

  expect(html).toContain('<h1>This page doesn’t exist</h1>');
  expect(html).toContain('There’s no page at <code class="ty-inline-code">examples/tides</code>.');
});

test('any other address no page answers says so, and names no address', () => {
  const html = renderToStaticMarkup(<PageNotFound />);

  expect(html).toContain('<h1>This page doesn&#x27;t exist</h1>');
  expect(html).not.toContain('There’s no page at');
});
