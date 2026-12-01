import type {QueryClient} from '@tanstack/react-query';
import {createRootRouteWithContext, HeadContent, Outlet, Scripts, useRouter} from '@tanstack/react-router';
import {AppProvider, AppShell, SHELL_HEAD_SCRIPT} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';
import {
  EARLY_INPUT_SCRIPT,
  FONT_PRELOADS,
  LinkProvider,
  LOCALE_PENDING_SCRIPT,
  THEME_SCRIPT
} from '@typerionlabs/ui';
import {preload} from 'react-dom';

import {LateCodeNotice} from '#/LateCodeNotice.tsx';
import {SITE_DESCRIPTION} from '#/lib/siteDescription.ts';
import {PageError} from '#/PageError.tsx';
import {PageNotFound} from '#/PageNotFound.tsx';

import stylesheet from '#/index.css?url';

/*
 * Components.
 */

export const Route = createRootRouteWithContext<{queryClient: QueryClient; host: EditorHost}>()({
  head: () => ({
    meta: [
      {charSet: 'utf-8'},
      {name: 'viewport', content: 'width=device-width, initial-scale=1'},
      {title: 'Typerion'},
      // A page with a summary of its own replaces this one.
      {name: 'description', content: SITE_DESCRIPTION}
    ],
    links: [
      {rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg'},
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
  notFoundComponent: RootNotFound,
  errorComponent: PageError
});

function RootDocument() {
  const router = useRouter();
  const {queryClient, host} = Route.useRouteContext();
  // React retains these resources through hydration rather than revalidating a face already in use.
  for (const href of FONT_PRELOADS) {
    preload(href, {as: 'font', type: 'font/woff2', crossOrigin: 'anonymous'});
  }
  return (
    // Theme and locale scripts mark the page before it hydrates, which React would otherwise warn of.
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {/* Every address is a path of this app, with no base path to add, so a link's href is as written. */}
        <LinkProvider
          navigate={href => void router.navigate({href})}
          preload={href => void router.preloadRoute<string, string>({to: href})}
        >
          <AppProvider host={host} queryClient={queryClient}>
            <Outlet />
          </AppProvider>
        </LinkProvider>
        <LateCodeNotice />
        <Scripts />
      </body>
    </html>
  );
}

/** An address outside every page, which still draws in a shell, so the notebooks stay a tap away. */
function RootNotFound() {
  return (
    <AppShell currentId={undefined}>
      <PageNotFound />
    </AppShell>
  );
}
