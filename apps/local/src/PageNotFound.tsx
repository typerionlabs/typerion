import {PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {ButtonLink} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** What an address no page answers is called, in its bar, its heading and its tab. */
export const PAGE_NOT_FOUND_TITLE = "This page doesn't exist";

/** What a library address that holds nothing is called, in the same three places. */
export const NODE_NOT_FOUND_TITLE = 'No such node';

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
      Nothing lives at <code>{address}</code>. The home page lists every node.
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
