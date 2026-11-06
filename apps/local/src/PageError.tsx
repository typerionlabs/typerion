import type {ErrorComponentProps} from '@tanstack/react-router';
import {AppShell} from '@typerionlabs/editor';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A page that failed as it drew, inside the shell, so one broken page never takes the app down. */
export function PageError({error}: ErrorComponentProps) {
  const reason = error instanceof Error ? error.message : String(error);
  return (
    <AppShell currentId={undefined}>
      <h1 className={title}>This page couldn’t be shown</h1>
      <p className={note}>{reason} Reload the page to try again.</p>
    </AppShell>
  );
}

/*
 * Styles.
 */

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const note = css({fontSize: 'note', color: 'text.muted'});
