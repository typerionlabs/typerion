import {createRootRoute, HeadContent, Outlet, Scripts} from '@tanstack/react-router';
import {FONT_PRELOADS} from '@typerionlabs/ui';

import stylesheet from '#/index.css?url';

/*
 * Components.
 */

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {charSet: 'utf-8'},
      {name: 'viewport', content: 'width=device-width, initial-scale=1'},
      {title: 'Typerion'}
    ],
    // The stylesheet and the fonts, linked in the server-rendered head, so the first frame paints
    // styled and in the design system's fonts.
    links: [
      ...FONT_PRELOADS.map(href => ({
        rel: 'preload',
        href,
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous' as const
      })),
      {rel: 'stylesheet', href: stylesheet}
    ]
  }),
  component: RootDocument
});

function RootDocument() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
