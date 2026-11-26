import type {ReactNode} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A page's title and the lede under it. */
export function PageHeading({
  title,
  lede,
  mark,
  lines = 'text',
  ledeWidth = 'reading',
  layout = 'page'
}: {
  readonly title: string;
  readonly lede: string;
  /** A picture drawn before the title, as the front page's brand mark is. */
  readonly mark?: ReactNode;
  /**
   * `fields` sets each line in the box its editable field takes, so a notebook switching from Edit to
   * Preview moves none of its text. A page with nothing to edit sets its text on the column.
   */
  readonly lines?: 'text' | 'fields';
  readonly ledeWidth?: 'reading' | 'full';
  /** Listings reserve the brand mark's height even when their heading has no mark. */
  readonly layout?: 'page' | 'listing';
}) {
  const lineClass = lines === 'fields' ? pageHeading.line : undefined;
  return (
    <header className={pageHeading.column}>
      <h1
        className={pageHeading.title}
        data-marked={mark === undefined ? undefined : true}
        data-layout={layout}
      >
        {mark}
        <span className={lineClass}>{describeTitle(title)}</span>
      </h1>
      {(lede !== '' || lines === 'fields') && (
        <p className={pageHeading.lede} data-width={ledeWidth}>
          <span className={lineClass}>{lede}</span>
        </p>
      )}
    </header>
  );
}

/*
 * Styles.
 */

/** The heading's parts, which a notebook's editable title and description take too. */
export const pageHeading = {
  column: css({display: 'flex', flexDirection: 'column', gap: 'hero.gap'}),
  title: css({
    fontFamily: 'heading',
    fontSize: 'title',
    fontWeight: 'title',
    color: 'text',
    // A long one-word title breaks rather than running under the edge of a narrow phone.
    overflowWrap: 'anywhere',
    narrowDown: {fontSize: 'title.narrow'},
    '&[data-layout=listing]': {
      display: 'flex',
      alignItems: 'center',
      minHeight: 'listingTitle'
    },
    // Beside a mark, the line takes only its text's width, so the two share a line where they fit.
    '&[data-marked]': {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 'hero.gap',
      '& > span': {width: 'auto', minWidth: 'none'}
    }
  }),
  lede: css({
    maxWidth: 'lede',
    fontSize: 'lede',
    color: 'text.muted',
    overflowWrap: 'break-word',
    textWrap: 'balance',
    '&[data-width=full]': {maxWidth: 'unset', textWrap: 'wrap'}
  }),
  /** A line's box: outdented by its padding and edged like a field, so its text sits where a field's does. */
  line: css({
    display: 'block',
    boxSizing: 'border-box',
    width: 'fill',
    minHeight: 'heroLine',
    marginInline: '-hero.inline',
    paddingBlock: 'hero.block',
    paddingInline: 'hero.inline',
    borderWidth: 'control',
    borderStyle: 'solid',
    borderColor: 'transparent'
  })
};

/*
 * Helpers.
 */

function describeTitle(title: string): string {
  return title.trim() === '' ? 'Untitled' : title;
}
