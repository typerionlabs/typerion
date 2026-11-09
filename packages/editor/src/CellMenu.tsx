import {
  addGlyph,
  downloadGlyph,
  fileTableGlyph,
  deleteGlyph,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  moreHorizontalGlyph,
  renameGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {useEffect, useId, useState} from 'react';

import type {DataGridActions} from '#/types/dataGrid.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** What a cell's menu does. A move with nowhere to go is `undefined`, and its row is unavailable. */
export type CellActions = {
  readonly onRename: () => void;
  readonly onAddBelow: () => void;
  readonly onMoveUp: (() => void) | undefined;
  readonly onMoveDown: (() => void) | undefined;
  readonly onDelete: () => void;
};

/*
 * Constants.
 */

/** How long a first press of Delete waits for the confirming second. */
const DELETE_CONFIRM_MS = 4000;

/*
 * Components.
 */

/**
 * A cell's less frequent actions. Delete takes a second press, since a deleted cell can't be brought
 * back. Shape edits wait for the menu to close so they can move focus to the name's field or the
 * add-cell choice. File actions keep the original menu gesture so the browser permits the picker.
 */
export function CellMenu({
  cellName,
  actions,
  dataActions
}: {
  readonly cellName: string;
  readonly actions: CellActions;
  readonly dataActions?: DataGridActions | 'loading' | undefined;
}) {
  const isHydrated = useIsHydrated();
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const buttonId = useId();

  useEffect(() => {
    if (!isConfirmingDelete) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setIsConfirmingDelete(false);
      setAnnouncement('Delete cancelled.');
    }, DELETE_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [isConfirmingDelete]);

  const act = (key: string | number): void => {
    if (key === 'import-table' || key === 'export-table') {
      if (dataActions === undefined || dataActions === 'loading') {
        throw new Error('The data grid is not ready for file actions.');
      }
      setIsConfirmingDelete(false);
      // File pickers need this actual menu gesture, not the deferred shape-edit path.
      if (key === 'import-table') {
        dataActions.chooseFile();
      } else {
        dataActions.exportTable();
      }
      return;
    }
    if (key === 'delete' && !isConfirmingDelete) {
      setIsConfirmingDelete(true);
      setAnnouncement('Press again to delete.');
      return;
    }
    setIsConfirmingDelete(false);
    const byKey: Readonly<Record<string, (() => void) | undefined>> = {
      rename: actions.onRename,
      'add-below': actions.onAddBelow,
      'move-up': actions.onMoveUp,
      'move-down': actions.onMoveDown,
      delete: actions.onDelete
    };
    window.setTimeout(() => {
      byKey[String(key)]?.();
      if (key === 'move-up' || key === 'move-down') {
        requestAnimationFrame(() => document.getElementById(buttonId)?.focus());
      }
    });
  };

  return (
    <>
      <MenuTrigger
        onOpenChange={isOpen => {
          if (!isOpen && isConfirmingDelete) {
            setIsConfirmingDelete(false);
            setAnnouncement('Delete cancelled.');
          }
        }}
      >
        <IconButton
          id={buttonId}
          glyph={moreHorizontalGlyph}
          label={`Actions for cell ${cellName}`}
          variant="quiet"
          size="sm"
          isDisabled={!isHydrated}
        />
        <Menu placement="bottom end" onAction={act}>
          <MenuItem id="rename" icon={renameGlyph}>
            Rename
          </MenuItem>
          <MenuItem id="add-below" icon={addGlyph}>
            Add cell below…
          </MenuItem>
          <MenuItem id="move-up" lead="icon-room" isDisabled={actions.onMoveUp === undefined}>
            Move up
          </MenuItem>
          <MenuItem id="move-down" lead="icon-room" isDisabled={actions.onMoveDown === undefined}>
            Move down
          </MenuItem>
          {dataActions !== undefined && (
            <>
              <MenuSeparator />
              <MenuItem id="import-table" icon={fileTableGlyph} isDisabled={dataActions === 'loading'}>
                Import table…
              </MenuItem>
              <MenuItem id="export-table" icon={downloadGlyph} isDisabled={dataActions === 'loading'}>
                Export CSV
              </MenuItem>
            </>
          )}
          <MenuSeparator />
          <MenuItem id="delete" icon={deleteGlyph} tone="danger" shouldCloseOnSelect={isConfirmingDelete}>
            {isConfirmingDelete ? 'Press again to delete' : 'Delete'}
          </MenuItem>
        </Menu>
      </MenuTrigger>
      <span className={announcementOnly} role="status">
        {announcement}
      </span>
    </>
  );
}

const announcementOnly = css({srOnly: true});
