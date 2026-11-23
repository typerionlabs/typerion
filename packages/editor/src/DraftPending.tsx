import {Skeleton} from '@typerionlabs/ui';

import {PageFrame} from '#/PageFrame.tsx';
import {PageHeading} from '#/PageHeading.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Keeps the known title and column fixed while the notebook's unknown cells arrive. */
export function DraftPending({title}: {title: string | undefined}) {
  return (
    <PageFrame
      title={title ?? 'Opening notebook'}
      heading={title === undefined ? undefined : <PageHeading title={title} lede="" lines="fields" />}
    >
      <div className={pendingCells} aria-busy="true" aria-label="Notebook cells" role="region">
        <Skeleton shape="block" height="file.lines" />
        <Skeleton shape="block" height="file.lines" />
        <Skeleton shape="block" height="file.lines" />
      </div>
    </PageFrame>
  );
}

/*
 * Styles.
 */

const pendingCells = css({display: 'flex', flexDirection: 'column', gap: 'notebook'});
