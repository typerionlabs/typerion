import type {ErrorComponentProps} from '@tanstack/react-router';
import {AppShell, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {checkIsLeaving, subscribeLeaving} from '@typerionlabs/editor/leaving-page';
import {useEffect, useSyncExternalStore} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const MODULE_IMPORT_FAILURE =
  /^(?:Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed)/;

/*
 * Components.
 */

/**
 * A failed page inside its route's existing shell. While the page is being left it shows nothing,
 * since a load the browser stopped isn't the page's failure. A reader who stays, after a download or
 * a cancelled prompt, sees it once they press or type again.
 */
export function PageError({error}: ErrorComponentProps) {
  const isLeaving = useSyncExternalStore(subscribeLeaving, checkIsLeaving, checkIsNotLeaving);
  useEffect(() => {
    if (!isLeaving) {
      reloadMissingRoute(error);
    }
  }, [error, isLeaving]);
  if (isLeaving) {
    return null;
  }
  const reason = error instanceof Error ? error.message : String(error);
  return (
    <PageFrame title="Page error" heading={<PageHeading title="This page couldn’t be shown" lede="" />}>
      <p className={note}>{reason} Reload the page to try again.</p>
    </PageFrame>
  );
}

/** A boundary replacing the shell must supply it, unlike a failed page inside the shell's outlet. */
export function ShellPageError(props: ErrorComponentProps) {
  return (
    <AppShell currentId={undefined}>
      <PageError {...props} />
    </AppShell>
  );
}

/*
 * Styles.
 */

const note = css({fontSize: 'note', color: 'text.muted'});

/*
 * Helpers.
 */

/**
 * Shares TanStack's one-reload guard for imports a route loader makes, not just its lazy component.
 * @sideEffect Records the failed module in session storage and reloads the page.
 */
function reloadMissingRoute(error: unknown): void {
  if (!(error instanceof Error) || !MODULE_IMPORT_FAILURE.test(error.message)) {
    return;
  }
  const key = `tanstack_router_reload:${error.message}`;
  try {
    if (window.sessionStorage.getItem(key) !== null) {
      return;
    }
    window.sessionStorage.setItem(key, '1');
  } catch {
    return;
  }
  window.location.reload();
}

/** The server draws a page that is never being left. */
function checkIsNotLeaving(): boolean {
  return false;
}
