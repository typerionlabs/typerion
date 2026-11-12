import type {QueryClient} from '@tanstack/react-query';
import {createRootRouteWithContext, HeadContent, Outlet, Scripts, useRouter} from '@tanstack/react-router';
import {AppProvider, AppShell, PageFrame, SHELL_HEAD_SCRIPT} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';
import {
  EARLY_INPUT_SCRIPT,
  FONT_PRELOADS,
  ButtonLink,
  LinkProvider,
  LOCALE_PENDING_SCRIPT,
  THEME_SCRIPT
} from '@typerionlabs/ui';

import {PageError} from '#/PageError.tsx';
import {css} from '#styled-system/css/index.js';

import stylesheet from '#/index.css?url';

/*
 * Components.
 */

export const Route = createRootRouteWithContext<{queryClient: QueryClient; host: EditorHost}>()({
  head: () => ({
    meta: [
      {charSet: 'utf-8'},
      {name: 'viewport', content: 'width=device-width, initial-scale=1'},
      {title: 'Typerion'}
    ],
    // The stylesheet and the fonts, linked in the server-rendered head, so the first frame paints
    // styled and in the design system's fonts.
    links: [
      {rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg'},
      ...FONT_PRELOADS.map(href => ({
        rel: 'preload',
        href,
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous' as const
      })),
      {rel: 'stylesheet', href: stylesheet}
    ],
    // Theme, locale, input and shell controls are ready before the app's code loads.
    scripts: [
      {children: THEME_SCRIPT},
      {children: EARLY_INPUT_SCRIPT},
      {children: LOCALE_PENDING_SCRIPT},
      {children: SHELL_HEAD_SCRIPT}
    ]
  }),
  component: RootDocument,
  notFoundComponent: PageNotFound,
  errorComponent: PageError
});

function RootDocument() {
  const router = useRouter();
  const {queryClient, host} = Route.useRouteContext();
  return (
    // Theme and locale scripts mark the page before it hydrates, which React would otherwise warn of.
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {/* Every address is a path of this app, with no base path to add, so a link's href is as written. */}
        <LinkProvider navigate={href => void router.navigate({href})}>
          <AppProvider host={host} queryClient={queryClient}>
            <Outlet />
          </AppProvider>
        </LinkProvider>
        <Scripts />
      </body>
    </html>
  );
}

/** Any address no page answers, inside the shell, so the notebooks stay a tap away. */
function PageNotFound() {
  return (
    <AppShell currentId={undefined}>
      <PageFrame title="Page not found" heading={<h1 className={title}>This page doesn't exist</h1>}>
        <p className={note}>Check the link you followed, or start from the home page.</p>
        <div>
          <ButtonLink href="/">Back to the home page</ButtonLink>
        </div>
      </PageFrame>
    </AppShell>
  );
}

/*
 * Styles.
 */

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const note = css({fontSize: 'note', color: 'text.muted'});
