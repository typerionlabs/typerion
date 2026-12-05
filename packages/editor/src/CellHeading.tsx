import type {CellLanguage} from '@typerionlabs/format';

import {CellLanguageLabel} from '#/CellLanguageLabel.tsx';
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
  readonly onRename: (name: string, signal: AbortSignal) => string | undefined | Promise<string | undefined>;
  readonly actions: CellActions;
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
  return (
    <>
      <CellLanguageLabel language={language} />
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
