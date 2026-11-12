import {PageFrame} from '@typerionlabs/editor/app';
import {ButtonLink} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Any address no page answers. It draws inside the one shell, so the notebooks stay a tap away. */
export function PageNotFound() {
  return (
    <PageFrame title="This page doesn't exist" heading={<h1 className={title}>This page doesn't exist</h1>}>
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
