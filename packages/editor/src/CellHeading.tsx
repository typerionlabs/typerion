import type {CellLanguage} from '@typerionlabs/format';

import type {CellActions} from '#/CellMenu.tsx';
import {CellNameEditor} from '#/CellNameEditor.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** How the author renames a cell and reaches its menu, from the cell's header. */
export type CellAuthoring = {
  readonly isRenaming: boolean;
  readonly onRenamingChange: (renaming: 'open' | 'closed') => void;
  /** Why a name can't be used, as it's typed, or `undefined` when it can. */
  readonly validateName: (name: string) => string | undefined;
  /** Applies a new name. Returns why it was refused, or `undefined` once it's applied. */
  readonly onRename: (name: string) => string | undefined;
  readonly actions: CellActions;
};

/*
 * Constants.
 */

/** A cell's language as its badge marks it, and as the badge's tooltip and accessible name read. */
const LANGUAGE_NAMES: Readonly<Record<CellLanguage, {readonly short: string; readonly full: string}>> = {
  ts: {short: 'TS', full: 'TypeScript'},
  py: {short: 'PY', full: 'Python'},
  md: {short: 'MD', full: 'Text, written in Markdown'},
  data: {short: 'DATA', full: 'Data you type in'},
  sql: {short: 'SQL', full: 'SQL, run by DuckDB'},
  r: {short: 'R', full: 'R'}
};

/*
 * Components.
 */

/** The cell's language and its name, which a press lets the author rename. */
export function CellHeading({
  cellName,
  language,
  authoring
}: {
  readonly cellName: string;
  readonly language: CellLanguage;
  readonly authoring: CellAuthoring;
}) {
  const names = LANGUAGE_NAMES[language];
  return (
    <>
      <abbr className={languageBadge} title={names.full} aria-label={names.full}>
        <span className={centeredCaps}>{names.short}</span>
      </abbr>
      <h2 className={cellHeading}>
        <CellNameEditor
          name={cellName}
          isEditing={authoring.isRenaming}
          onEditingChange={authoring.onRenamingChange}
          validate={authoring.validateName}
          onRename={authoring.onRename}
        />
      </h2>
    </>
  );
}

/*
 * Styles.
 */

const languageBadge = css({
  flex: 'none',
  boxSizing: 'content-box',
  width: 'badge',
  paddingBlock: 'badge.block',
  paddingInline: 'badge.inline',
  marginRight: '-cell.badgeOverlap',
  borderRadius: 'badge',
  backgroundColor: 'code.bg',
  fontFamily: 'code',
  fontSize: 'badge',
  fontWeight: 'badge',
  lineHeight: 'badge',
  // A fixed line slot keeps the badge's size independent of its font's trimmed cap height.
  '@supports (text-box: trim-both cap alphabetic)': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: 'cellHeaderLine'
  },
  textAlign: 'center',
  color: 'text.muted',
  // An `abbr` is underlined by default, and its tooltip already explains it.
  textDecoration: 'none',
  cursor: 'default',
  userSelect: 'none'
});

const centeredCaps = css({
  display: 'block',
  '@supports (text-box: trim-both cap alphabetic)': {textBox: 'trim-both cap alphabetic'}
});

const cellHeading = css({
  display: 'flex',
  // Shrinking shares a shortfall by weight, and any share at all ellipsizes the status. This weight
  // leaves the status less than a layout unit, a sixty-fourth of a pixel, while the name has room.
  flexShrink: 1000000,
  minWidth: 'cellNameMin',
  fontFamily: 'code',
  fontSize: 'code',
  fontWeight: 'name'
});
