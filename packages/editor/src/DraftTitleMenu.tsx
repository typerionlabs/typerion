import {Button, chevronDownGlyph, Icon} from '@typerionlabs/ui';
import {useLayoutEffect, useRef} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {NotebookMenu} from '#/NotebookMenu.tsx';
import type {NotebookMenuProps} from '#/NotebookMenu.tsx';
import type {DraftActionApi} from '#/types/draftActions.ts';
import {css} from '#styled-system/css/index.js';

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
  const {host, drafts} = useApp();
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
      host.navigate(host.paths.home);
    }
  };

  return (
    <NotebookMenu
      key={JSON.stringify([pathname, groupKey, ownerKey])}
      notebook={{id, title}}
      store={store}
      ownerKey={ownerKey}
      onRemove={remove}
      download={download}
      access={access}
      renderTrigger={(displayTitle, availability) => (
        <Button
          variant="quiet"
          className={titleButton}
          aria-label={displayTitle}
          isDisabled={availability === 'disabled'}
        >
          <span className={titleText}>{displayTitle}</span>
          <Icon glyph={chevronDownGlyph} size="md" className={titleChevron} />
        </Button>
      )}
    />
  );
}

const titleButton = css({
  flexShrink: '1',
  minWidth: 'none',
  gap: 'row.gap',
  fontFamily: 'body',
  fontSize: 'pageTitle',
  fontWeight: 'pageTitle',
  color: 'text',
  _pointerCoarse: {minHeight: 'touchTarget'}
});
const titleText = css({
  minWidth: 'pageTitle',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
});
const titleChevron = css({color: 'text.muted', flexShrink: '0'});
