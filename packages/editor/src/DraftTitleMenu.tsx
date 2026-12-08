import {Button, chevronDownGlyph, Icon} from '@typerionlabs/ui';
import {useLayoutEffect, useRef} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {draftTitle} from '#/draftTitle.styles.ts';
import {NotebookMenu} from '#/NotebookMenu.tsx';
import type {NotebookMenuProps} from '#/NotebookMenu.tsx';
import type {DraftActionApi} from '#/types/draftActions.ts';

export function DraftTitleMenu({
  id,
  title,
  store,
  download,
  access
}: {
  id: string;
  title: string;
  store: NotebookMenuProps['store'];
  download: NotebookMenuProps['download'];
  access: DraftActionApi | undefined;
}) {
  const {host, drafts, returnRemovedNotebookHome} = useApp();
  const pathname = host.usePathname();
  const group = host.notebookGroups?.find(entry => entry.store === store && entry.edit(id) === pathname);
  const ownerKey = group?.ownerKey;
  const groupKey = group?.key;
  const owner = useRef<object | undefined>(undefined);
  useLayoutEffect(() => {
    const current = {};
    owner.current = current;
    return () => {
      if (owner.current === current) {
        owner.current = undefined;
      }
    };
  }, [host, store, id, pathname, groupKey, ownerKey]);

  const remove = async (notebookId: string): Promise<void> => {
    const current = owner.current;
    if (current === undefined) {
      return;
    }
    await drafts.remove(store, notebookId);
    if (owner.current === current) {
      returnRemovedNotebookHome(group?.edit(notebookId) ?? host.paths.edit(notebookId), pathname);
    }
  };

  return (
    <span className={draftTitle.slot} data-draft-title>
      <NotebookMenu
        key={JSON.stringify([pathname, groupKey, ownerKey])}
        notebook={{id, title}}
        store={store}
        ownerKey={ownerKey}
        onRemove={remove}
        download={download}
        access={access}
        renderTrigger={(displayTitle, confirmationGlyph) => (
          <Button
            variant="quiet"
            labelOverflow="truncates"
            className={draftTitle.button}
            aria-label={displayTitle}
          >
            <span title={displayTitle}>{displayTitle}</span>
            <Icon glyph={confirmationGlyph ?? chevronDownGlyph} size="md" className={draftTitle.chevron} />
          </Button>
        )}
      />
    </span>
  );
}
