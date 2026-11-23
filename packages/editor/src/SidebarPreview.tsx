import {Icon, infoGlyph} from '@typerionlabs/ui';
import {button} from '@typerionlabs/ui/recipes';
import {useId} from 'react';

import {SidebarPendingRows} from '#/SidebarPendingRows.tsx';
import {
  emptyLine,
  groupHeading,
  groupRow,
  notebooksSection,
  row,
  rows,
  screenReaderOnly,
  statusDot
} from '#/sidebarStyles.ts';
import type {SidebarPreviewGroup} from '#/types/sidebar.ts';

/*
 * Components.
 */

/** Native links keep cached notebooks usable before the full sidebar takes over their boxes. */
export function SidebarPreview({groups}: {groups: readonly SidebarPreviewGroup[]}) {
  return (
    <div className={notebooksSection}>
      {groups.map(group => (
        <PreviewGroup key={group.key} group={group} />
      ))}
    </div>
  );
}

function PreviewGroup({group}: {group: SidebarPreviewGroup}) {
  const headingId = useId();
  if (group.hideWhenEmpty === true && group.notebooks?.length === 0) {
    return undefined;
  }
  return (
    <section aria-labelledby={headingId} aria-busy={group.notebooks === undefined}>
      <div className={groupHeading}>
        {group.glyph !== undefined && <Icon glyph={group.glyph} size="label" />}
        <h2 id={headingId}>{group.label}</h2>
        {group.info !== undefined && (
          <span aria-hidden="true" className={button({variant: 'inline', size: 'sm', shape: 'icon'})}>
            <Icon glyph={infoGlyph} size="text" />
          </span>
        )}
      </div>
      {group.notebooks === undefined ? (
        <SidebarPendingRows />
      ) : (
        <>
          {group.notebooks.length === 0 && <p className={emptyLine}>Your notebooks show up here.</p>}
          <ul className={rows} data-sidebar-preview>
            {group.notebooks.map(notebook => (
              <li className={`${row} ${groupRow}`} key={notebook.id}>
                <a href={group.edit(notebook.id)}>
                  {notebook.title.trim() === '' ? 'Untitled' : notebook.title}
                </a>
                {notebook.status !== undefined && (
                  <span className={statusDot({tone: notebook.status.tone})} aria-hidden="true" />
                )}
                {notebook.status !== undefined && (
                  <span className={screenReaderOnly}>{notebook.status.label}</span>
                )}
                <span aria-hidden="true" className={button({variant: 'quiet', size: 'sm', shape: 'icon'})} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
