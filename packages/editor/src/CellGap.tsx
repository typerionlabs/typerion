import type {CellLanguage} from '@typerionlabs/format';
import {
  addGlyph,
  Button,
  IconButton,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  useIsHydrated
} from '@typerionlabs/ui';
import {useEffect, useId} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type CellKind = {
  readonly language: CellLanguage;
  readonly label: string;
  /** Content an article is written in, or code that computes. The add menu groups them so. */
  readonly group: 'content' | 'code';
};

/*
 * Constants.
 */

/**
 * The kinds of cell an author adds, in the order they reach for them while writing an article: its
 * words and its data, then code to work on them.
 */
const CELL_KINDS: readonly CellKind[] = [
  {language: 'md', label: 'Text', group: 'content'},
  {language: 'data', label: 'Data', group: 'content'},
  {language: 'ts', label: 'TypeScript', group: 'code'},
  {language: 'py', label: 'Python', group: 'code'},
  {language: 'r', label: 'R', group: 'code'},
  {language: 'sql', label: 'SQL', group: 'code'}
];

/** Holds a choice's "+" to its word, so a narrow row never leaves the sign alone on a line. */
const NO_BREAK_SPACE = '\u00A0';

const GROUPS = [
  {id: 'content', label: 'Content'},
  {id: 'code', label: 'Code'}
] as const;

/*
 * Components.
 */

/**
 * The dashed connector between two cells, with a small + that adds a cell right there, of a kind chosen
 * from the menu under it. The notebook holds whether it's open, so a cell's own menu can open it too.
 */
export function CellGap({
  cellName,
  isChoosing,
  onChoosingChange,
  onAdd
}: {
  readonly cellName: string;
  readonly isChoosing: boolean;
  readonly onChoosingChange: (choosing: 'open' | 'closed') => void;
  readonly onAdd: (language: CellLanguage) => void;
}) {
  const isHydrated = useIsHydrated();
  const label = `Add a cell after ${cellName}`;
  const buttonId = useId();
  useEffect(() => {
    if (isChoosing) {
      document.getElementById(buttonId)?.scrollIntoView({block: 'center'});
    }
  }, [isChoosing, buttonId]);
  const changeChoosing = (isOpen: boolean): void => {
    onChoosingChange(isOpen ? 'open' : 'closed');
    if (!isOpen) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body || document.activeElement === null) {
          document.getElementById(buttonId)?.focus();
        }
      });
    }
  };
  return (
    <div className={gap}>
      <MenuTrigger isOpen={isChoosing} onOpenChange={changeChoosing}>
        <IconButton
          id={buttonId}
          glyph={addGlyph}
          label={label}
          variant="insert"
          size="sm"
          isDisabled={!isHydrated}
        />
        <Menu
          placement="bottom"
          aria-label={label}
          autoFocus="first"
          onAction={key => onAdd(readLanguage(key))}
        >
          {GROUPS.map(group => (
            <MenuSection key={group.id} title={group.label}>
              {CELL_KINDS.filter(kind => kind.group === group.id).map(kind => (
                <MenuItem key={kind.language} id={kind.language}>
                  {kind.label}
                </MenuItem>
              ))}
            </MenuSection>
          ))}
        </Menu>
      </MenuTrigger>
    </div>
  );
}

/** The connector under the last cell, which leads down to the row that adds one. */
export function CellGapEnd() {
  return <div className={gap} aria-hidden="true" />;
}

/** Every kind of cell side by side under the last cell. A phone wraps them in pairs. */
export function AddCellRow({onAdd}: {readonly onAdd: (language: CellLanguage) => void}) {
  const isHydrated = useIsHydrated();
  return (
    <div className={addRow} role="group" aria-label="Add a cell">
      {CELL_KINDS.map(kind => (
        <Button
          key={kind.language}
          variant="insert"
          className={addChoice}
          isDisabled={!isHydrated}
          aria-label={`Add a ${kind.label} cell`}
          onPress={() => onAdd(kind.language)}
        >
          {`+${NO_BREAK_SPACE}${kind.label}`}
        </Button>
      ))}
    </div>
  );
}

/*
 * Styles.
 */

/** The space between cells, with a dashed line down its middle that reads as the notebook's flow. */
const gap = css({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 'cellGap',
  _pointerCoarse: {height: 'cellGap.coarse'},
  _before: {
    content: "''",
    position: 'absolute',
    inset: 'none',
    width: 'none',
    marginInline: 'auto',
    borderInlineStartWidth: 'connector',
    borderInlineStartStyle: 'dashed',
    borderInlineStartColor: 'border'
  }
});

const addRow = css({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: 'addCell.gap'
});

/** Each kind as wide as the widest, so the row reads as one set. A phone's row wraps them in pairs. */
const addChoice = css({minWidth: 'addCell.choice', narrowDown: {minWidth: 'addCell.choice.narrow'}});

/*
 * Helpers.
 */

function readLanguage(key: string | number): CellLanguage {
  const kind = CELL_KINDS.find(candidate => candidate.language === key);
  if (kind === undefined) {
    throw new Error(`The add menu offered a cell kind it doesn't know: ${String(key)}.`);
  }
  return kind.language;
}
