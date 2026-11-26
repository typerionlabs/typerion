import type {ReadPart} from '@typerionlabs/format';
import {
  announce,
  addGlyph,
  arrowDownGlyph,
  arrowUpGlyph,
  codeGlyph,
  downloadGlyph,
  exportGlyph,
  fileTableGlyph,
  deleteGlyph,
  IconButton,
  Menu,
  MenuItem,
  MenuSection,
  MenuSeparator,
  MenuTrigger,
  moreHorizontalGlyph,
  outputGlyph,
  Popover,
  renameGlyph,
  previewGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';

import type {NotebookExports} from '#/notebookExports.ts';
import {ExportsCard} from '#/NotebookExportsBadge.tsx';
import type {DataGridActions} from '#/types/dataGrid.ts';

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
  readonly readParts: readonly ReadPart[];
  readonly onReadPartsChange: (parts: readonly ReadPart[]) => void;
  readonly isPreview: boolean;
  readonly onTogglePreview: () => void;
};

/*
 * Constants.
 */

/** How long a first press of Delete waits for the confirming second. */
const DELETE_CONFIRM_MS = 4000;

/** Shorter than `Add cell below…`, so confirmation fits the menu's permanent actions. */
const DELETE_CONFIRM_LABEL = 'Confirm delete';

const PREVIEW_KEYS = ['preview'] as const;
const NO_PREVIEW_KEYS = [] as const;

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
  dataActions,
  notebookExports
}: {
  readonly cellName: string;
  readonly actions: CellActions;
  readonly dataActions?: DataGridActions | 'loading' | undefined;
  /** What the notebook shares, given only to the cell whose exports they are. */
  readonly notebookExports: NotebookExports | undefined;
}) {
  const isHydrated = useIsHydrated();
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  // Menu actions and dismissal can share an event, before React commits the new state.
  const deleteConfirmation = useRef(false);
  const [exportsAnchor, setExportsAnchor] = useState<HTMLElement | null>(null);
  const buttonId = useId();
  // A cell that stops being the exports cell closes the card, so it never reopens unasked.
  if (notebookExports === undefined && exportsAnchor !== null) {
    setExportsAnchor(null);
  }
  const isExportsOpen = exportsAnchor !== null;

  useEffect(() => {
    if (!isConfirmingDelete) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      deleteConfirmation.current = false;
      setIsConfirmingDelete(false);
    }, DELETE_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [isConfirmingDelete]);

  const cancelDelete = (): void => {
    if (!deleteConfirmation.current) {
      return;
    }
    deleteConfirmation.current = false;
    setIsConfirmingDelete(false);
    announce('Delete canceled.');
  };

  const openExports = (): void => {
    // The card opens once the menu has closed, from its button, so closing the card returns there.
    window.setTimeout(() => {
      const button = document.getElementById(buttonId);
      button?.focus({preventScroll: true});
      setExportsAnchor(button);
    });
  };

  const act = (key: string | number): void => {
    if (key === 'code' || key === 'output' || key === 'preview') {
      return;
    }
    if (key === 'import-table' || key === 'export-table') {
      const fileActions = readFileActions(dataActions);
      // File pickers need this actual menu gesture, not the deferred shape-edit path.
      if (key === 'import-table') {
        fileActions.chooseFile();
      } else {
        fileActions.exportTable();
      }
      return;
    }
    if (key === 'delete' && !deleteConfirmation.current) {
      deleteConfirmation.current = true;
      setIsConfirmingDelete(true);
      announce('Press again to delete.');
      return;
    }
    deleteConfirmation.current = false;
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

  const chooseAction = (key: string | number): void => {
    if (key !== 'delete') {
      cancelDelete();
    }
    if (key === 'exports') {
      openExports();
      return;
    }
    act(key);
  };

  return (
    <>
      <MenuTrigger
        onOpenChange={isOpen => {
          if (!isOpen) {
            cancelDelete();
          }
        }}
      >
        <IconButton
          id={buttonId}
          glyph={moreHorizontalGlyph}
          label={`Actions for cell ${cellName}`}
          tooltip="none"
          variant="quiet"
          size="sm"
          isDisabled={!isHydrated}
          aria-haspopup={isExportsOpen ? 'dialog' : undefined}
          aria-expanded={isExportsOpen ? true : undefined}
        />
        <Menu placement="bottom end" onAction={chooseAction}>
          <MenuItem id="rename" icon={renameGlyph}>
            Rename
          </MenuItem>
          <MenuItem id="add-below" icon={addGlyph}>
            Add cell below…
          </MenuItem>
          <MenuItem id="move-up" icon={arrowUpGlyph} isDisabled={actions.onMoveUp === undefined}>
            Move up
          </MenuItem>
          <MenuItem id="move-down" icon={arrowDownGlyph} isDisabled={actions.onMoveDown === undefined}>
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
          <MenuSection
            title="In read mode"
            selectionMode="multiple"
            selectedKeys={actions.readParts}
            shouldCloseOnSelect={false}
            onSelectionChange={keys => {
              const parts: ReadPart[] = [];
              if (keys === 'all' || keys.has('code')) {
                parts.push('code');
              }
              if (keys === 'all' || keys.has('output')) {
                parts.push('output');
              }
              actions.onReadPartsChange(parts);
            }}
          >
            <MenuItem id="code" icon={codeGlyph}>
              Code
            </MenuItem>
            <MenuItem id="output" icon={outputGlyph}>
              Output
            </MenuItem>
          </MenuSection>
          <MenuSeparator />
          <MenuSection
            aria-label="Notebook preview"
            selectionMode="multiple"
            selectedKeys={actions.isPreview ? PREVIEW_KEYS : NO_PREVIEW_KEYS}
            shouldCloseOnSelect={false}
            onSelectionChange={actions.onTogglePreview}
          >
            <MenuItem id="preview" icon={previewGlyph}>
              Use as preview
            </MenuItem>
          </MenuSection>
          {notebookExports !== undefined && (
            <>
              <MenuSeparator />
              <MenuItem id="exports" icon={exportGlyph}>
                Notebook exports
              </MenuItem>
            </>
          )}
          <MenuSeparator />
          <MenuItem
            id="delete"
            icon={deleteGlyph}
            tone="danger"
            shouldCloseOnSelect={isConfirmingDelete}
            onBlur={cancelDelete}
            onHoverEnd={cancelDelete}
          >
            {isConfirmingDelete ? DELETE_CONFIRM_LABEL : 'Delete'}
          </MenuItem>
        </Menu>
      </MenuTrigger>
      {notebookExports !== undefined && (
        <Popover
          label="Notebook exports"
          placement="bottom end"
          isOpen={isExportsOpen}
          onOpenChange={isOpen => setExportsAnchor(isOpen ? exportsAnchor : null)}
          triggerRef={{current: exportsAnchor}}
        >
          <ExportsCard names={notebookExports.names} importText={notebookExports.importText} />
        </Popover>
      )}
    </>
  );
}

/*
 * Helpers.
 */

function readFileActions(actions: DataGridActions | 'loading' | undefined): DataGridActions {
  if (actions === undefined || actions === 'loading') {
    throw new Error('The data grid is not ready for file actions.');
  }
  return actions;
}
