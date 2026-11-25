import {formatDisplayPreview} from '@typerionlabs/format/numbers';
import type {ReactNode} from 'react';

import {chevronRightGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {SERVER_LOCALE} from '#/numberText.ts';
import type {ValueSeparator} from '#/types/valueTree.ts';
import {valueTree} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

/** The label draws its separator after it, so a row's text stays its key and its preview. */
const SEPARATOR_MARKS = {'=': 'equals', '=>': 'arrow'} as const satisfies Record<ValueSeparator, string>;

/*
 * Components.
 */

/**
 * A value row's toggle, key and preview, the same whether the row rests or the tree has taken over, so
 * nothing moves as it does. `chevron` is the toggle's control, or `undefined` for a row that can't open.
 */
export function ValueRowContent({
  label,
  separator,
  preview,
  chevron
}: {
  label: string;
  separator: ValueSeparator;
  preview: string;
  chevron: ReactNode;
}) {
  const styles = valueTree();
  return (
    <>
      <span className={styles.toggle}>{chevron}</span>
      <span className={styles.label} data-separator={SEPARATOR_MARKS[separator]}>
        {label}
      </span>
      <span className={styles.preview} title={preview}>
        {formatDisplayPreview(preview, SERVER_LOCALE)}
      </span>
    </>
  );
}

/** The chevron's drawing, turned while its row is open. */
export function ValueChevron({isExpanded}: {isExpanded: boolean}) {
  return (
    <span className={valueTree().chevron} data-expanded={isExpanded || undefined}>
      <Icon glyph={chevronRightGlyph} size="text" />
    </span>
  );
}

/*
 * Helpers.
 */

/** A value row's name, read as the row shows it, since its key alone would hide its value. */
export function computeValueRowName(label: string, separator: ValueSeparator, preview: string): string {
  return `${label} ${separator} ${formatDisplayPreview(preview, SERVER_LOCALE)}`;
}
