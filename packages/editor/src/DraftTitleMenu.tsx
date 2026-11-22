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
    <span className={titleSlot}>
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
            labelOverflow="truncates"
            className={titleButton}
            aria-label={displayTitle}
            isDisabled={availability === 'disabled'}
          >
            <span>{displayTitle}</span>
            <Icon glyph={chevronDownGlyph} size="md" className={titleChevron} />
          </Button>
        )}
      />
    </span>
  );
}

/**
 * The title's place in the bar, whatever a host wraps its button in, so the title is the one that gives
 * way in the bar's row.
 */
const titleSlot = css({
  display: 'flex',
  alignItems: 'center',
  // Shrinking shares a shortfall by weight, and any share at all folds the save status's words. This
  // weight leaves the status less than a layout unit, a sixty-fourth of a pixel, while the title has
  // room to give.
  flexShrink: 1000000,
  // The least text the title keeps, with its ⌄, the button's padding and edges: about seven letters, as a
  // settled status gives way whole before the title goes under them.
  minWidth:
    'calc(token(sizes.titleMin) + token(spacing.pageBar.titleGap) + 2 * token(sizes.icon) / 3 + 2 * token(spacing.row.inline) + 2 * token(borderWidths.control))',
  // A failure never goes, so on a bar too narrow for both the title goes down to a letter and its
  // ellipsis, leaving the folded failure its room.
  '[data-page-bar]:has([data-save-state="failed"]) &': {
    minWidth:
      'max(calc(token(sizes.titleMin.folded) + token(spacing.pageBar.titleGap) + 2 * token(sizes.icon) / 3 + 2 * token(spacing.row.inline) + 2 * token(borderWidths.control)), min(calc(token(sizes.titleMin) + token(spacing.pageBar.titleGap) + 2 * token(sizes.icon) / 3 + 2 * token(spacing.row.inline) + 2 * token(borderWidths.control)), calc(100% - token(sizes.saveStatusShort) - token(spacing.pageBar.gap))))'
  },
  '& > *': {flexGrow: '1'}
});

const titleButton = css({
  flexGrow: '1',
  gap: 'pageBar.titleGap',
  paddingInline: 'row.inline',
  // The chevron's empty right third counts toward the visible padding.
  paddingInlineEnd: 'calc(token(spacing.row.inline) - token(sizes.icon) / 3)',
  fontFamily: 'body',
  fontSize: 'pageTitle',
  fontWeight: 'pageTitle',
  color: 'text',
  _pointerCoarse: {minHeight: 'touchTarget'}
});
const titleChevron = css({color: 'text.muted', flexShrink: '0'});
