import type {ComponentProps} from 'react';

import {proseFrameStyles, proseMeasureStyles} from '#/lib/proseColumn.ts';
import {PageHeading} from '#/PageHeading.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A notebook's title and description as a reader sees them, in its prose column, where its text starts. */
export function ArticleHeading(props: ComponentProps<typeof PageHeading>) {
  return (
    <div className={frame}>
      <div className={measure}>
        <PageHeading {...props} />
      </div>
    </div>
  );
}

/*
 * Styles.
 */

const frame = css(proseFrameStyles);
const measure = css(proseMeasureStyles);
