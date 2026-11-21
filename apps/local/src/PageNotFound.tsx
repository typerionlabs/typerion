import {PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {NODE_NOT_FOUND_TITLE, NodeNotFoundNote} from '@typerionlabs/editor/node-not-found';
import {ButtonLink} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** What an address no page answers is called, in its bar, its heading and its tab. */
export const PAGE_NOT_FOUND_TITLE = "This page doesn't exist";

/*
 * Components.
 */

/** Any address no page answers. It draws inside the one shell, so the notebooks stay a tap away. */
export function PageNotFound() {
  return (
    <NotFoundFrame title={PAGE_NOT_FOUND_TITLE}>
      Check the link you followed, or start from the home page.
    </NotFoundFrame>
  );
}

/** A library address that holds nothing, which names the `<workspace>/<name>` it was asked for. */
export function NodeNotFound({address}: {address: string}) {
  return (
    <NotFoundFrame title={NODE_NOT_FOUND_TITLE}>
      <NodeNotFoundNote address={address} />
    </NotFoundFrame>
  );
}

function NotFoundFrame({title, children}: {title: string; children: ReactNode}) {
  return (
    <PageFrame title={title} heading={<PageHeading title={title} lede="" />}>
      <p className={note}>{children}</p>
      <div>
        <ButtonLink href="/">Back to the home page</ButtonLink>
      </div>
    </PageFrame>
  );
}

/*
 * Styles.
 */

const note = css({fontSize: 'note', color: 'text.muted'});
