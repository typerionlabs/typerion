import {PageFrame} from '@typerionlabs/editor/app';
import {ButtonLink} from '@typerionlabs/ui';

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
    <PageFrame title={PAGE_NOT_FOUND_TITLE} heading={<h1 className={title}>{PAGE_NOT_FOUND_TITLE}</h1>}>
      <p className={note}>Check the link you followed, or start from the home page.</p>
      <div>
        <ButtonLink href="/">Back to the home page</ButtonLink>
      </div>
    </PageFrame>
  );
}

/*
 * Styles.
 */

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const note = css({fontSize: 'note', color: 'text.muted'});
