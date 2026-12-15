import type {QueryClient} from '@tanstack/react-query';
import {createRootRouteWithContext, HeadContent, Outlet, Scripts, useRouter} from '@tanstack/react-router';
import {AppProvider, AppShell, SHELL_HEAD_SCRIPT} from '@typerionlabs/editor/app';
import type {EditorHost} from '@typerionlabs/editor/app';
import {
  EARLY_INPUT_SCRIPT,
  FONT_PRELOADS,
  LinkProvider,
  KeyboardPlatformProvider,
  LOCALE_PENDING_SCRIPT,
  PageOriginProvider,
  THEME_SCRIPT
} from '@typerionlabs/ui';
import {preload} from 'react-dom';

import {LateCodeNotice} from '#/LateCodeNotice.tsx';
import type {LocalStores} from '#/lib/localHost.ts';
import {SITE_DESCRIPTION} from '#/lib/siteDescription.ts';
import {ShellPageError} from '#/PageError.tsx';
import {PageNotFound} from '#/PageNotFound.tsx';
import {readRequestKeyboardPlatform} from '#/server/keyboardPlatform.ts';
import {readRequestFolderMount} from '#/server/notebookFolderMount.ts';
import {readRequestPageOrigin} from '#/server/pageOrigin.ts';

import stylesheet from '#/index.css?url';

/*
 * Components.
 */

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
  host: EditorHost;
  stores: LocalStores;
}>()({
  loader: async () => {
    const [keyboardPlatform, folder, pageOrigin] = await Promise.all([
      readRequestKeyboardPlatform(),
      readRequestFolderMount(),
      readRequestPageOrigin()
    ]);
    return {keyboardPlatform, folder, pageOrigin};
  },
  staleTime: Infinity,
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
  errorComponent: ShellPageError
});

function RootDocument() {
  const router = useRouter();
  const {queryClient, host} = Route.useRouteContext();
  const {keyboardPlatform, pageOrigin} = Route.useLoaderData();
  // React retains these resources through hydration rather than revalidating a face already in use.
  for (const href of FONT_PRELOADS) {
    preload(href, {as: 'font', type: 'font/woff2', crossOrigin: 'anonymous'});
  }
  return (
    // Theme and locale scripts mark the page before it hydrates, which React would otherwise warn of.
    <html lang="en" data-keyboard-platform={keyboardPlatform} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <KeyboardPlatformProvider platform={keyboardPlatform}>
          <PageOriginProvider origin={pageOrigin}>
            <LinkProvider
              navigate={href => void router.navigate({href})}
              preload={href => void router.preloadRoute<string, string>({to: href})}
            >
              <AppProvider host={host} queryClient={queryClient}>
                <Outlet />
              </AppProvider>
            </LinkProvider>
          </PageOriginProvider>
        </KeyboardPlatformProvider>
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
