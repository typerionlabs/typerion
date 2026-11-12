import type {ErrorComponentProps} from '@tanstack/react-router';
import {AppShell, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {checkIsLeaving, subscribeLeaving} from '@typerionlabs/editor/leaving-page';
import {useSyncExternalStore} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * A page that failed as it drew, inside the shell, so one broken page never takes the app down. While the
 * page is being left it shows nothing, since a load the browser stopped isn't the page's failure. A reader
 * who stays, after a download or a cancelled prompt, sees it once they press or type again.
 */
export function PageError({error}: ErrorComponentProps) {
  const isLeaving = useSyncExternalStore(subscribeLeaving, checkIsLeaving, checkIsNotLeaving);
  if (isLeaving) {
    return null;
  }
  const reason = error instanceof Error ? error.message : String(error);
  return (
    <AppShell currentId={undefined}>
      <PageFrame title="Page error" heading={<PageHeading title="This page couldn’t be shown" lede="" />}>
        <p className={note}>{reason} Reload the page to try again.</p>
      </PageFrame>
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

/** The server draws a page that is never being left. */
function checkIsNotLeaving(): boolean {
  return false;
}
