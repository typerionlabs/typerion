import {Skeleton, useIsHydrated} from '@typerionlabs/ui';

import {useApp} from '#/AppProvider.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {PageHeading, pageHeading} from '#/PageHeading.tsx';
import type {NotebookStore} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Keeps the known title and column fixed while the notebook's unknown cells arrive. */
export function DraftPending({notebookId, store}: {notebookId: string; store: NotebookStore}) {
  const {host} = useApp();
  const isHydrated = useIsHydrated();
  const listedTitle = host.notebookGroups
    ?.find(group => group.store === store)
    ?.initialNotebooks?.find(notebook => notebook.id === notebookId)?.title;
  const title =
    listedTitle ??
    (isHydrated ? store.readKeptList().find(notebook => notebook.id === notebookId)?.title : undefined);
  return (
    <PageFrame
      title={title ?? 'Opening notebook'}
      heading={
        title === undefined ? (
          <header className={pageHeading.column} aria-hidden="true">
            <h1 className={pageHeading.title}>
              <span className={pageHeading.line}>
                <Skeleton width="menu" />
              </span>
            </h1>
            <p className={pageHeading.lede}>
              <span className={pageHeading.line} />
            </p>
          </header>
        ) : (
          <PageHeading title={title} lede="" lines="fields" />
        )
      }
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
