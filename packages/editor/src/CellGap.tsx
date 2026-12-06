import type {CellLanguage} from '@typerionlabs/format';
import {CELL_LANGUAGES, LANGUAGES, LANGUAGE_NAMES} from '@typerionlabs/format/languages';
import {addGlyph, Button, IconButton, Menu, MenuItem, MenuSection, MenuTrigger} from '@typerionlabs/ui';
import {useId} from 'react';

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
const CELL_KINDS: readonly CellKind[] = CELL_LANGUAGES.map(language => ({
  language,
  label: LANGUAGE_NAMES[language].name,
  group: LANGUAGES[language].kind === 'text' || LANGUAGES[language].kind === 'data' ? 'content' : 'code'
}));

/** Each add-cell choice's name, with the article its kind's name takes aloud. */
const ADD_CELL_NAMES: Readonly<Record<CellLanguage, string>> = {
  md: 'Add a Text cell',
  data: 'Add a Data cell',
  ts: 'Add a TypeScript cell',
  py: 'Add a Python cell',
  r: 'Add an R cell',
  lua: 'Add a Lua cell',
  sql: 'Add a SQL cell'
};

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
  const label = `Add a cell after ${cellName}`;
  const buttonId = useId();
  const changeChoosing = (isOpen: boolean): void => {
    onChoosingChange(isOpen ? 'open' : 'closed');
    if (!isOpen) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body || document.activeElement === null) {
          document.getElementById(buttonId)?.focus({preventScroll: true});
        }
      });
    }
  };
  return (
    <div className={gap}>
      <MenuTrigger isOpen={isChoosing} onOpenChange={changeChoosing}>
        <IconButton id={buttonId} glyph={addGlyph} label={label} variant="insert" size="sm" />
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
  return (
    <div className={addRow} role="group" aria-label="Add a cell">
      {CELL_KINDS.map(kind => (
        <Button
          key={kind.language}
          variant="insert"
          className={addChoice}
          aria-label={ADD_CELL_NAMES[kind.language]}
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
