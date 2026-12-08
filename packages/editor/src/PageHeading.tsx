import type {ReactElement} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A page's title and the lede under it. */
export function PageHeading({
  title,
  lede,
  lines = 'text',
  ledeWidth = 'reading',
  layout = 'page',
  titleVisibility = 'visible',
  level = 1
}: {
  readonly title: string | ReactElement;
  readonly lede: string;
  /**
   * `fields` sets each line in the box its editable field takes, so a notebook switching from Edit to
   * Preview moves none of its text. A page with nothing to edit sets its text on the column.
   */
  readonly lines?: 'text' | 'fields';
  readonly ledeWidth?: 'reading' | 'full';
  /** Listings reserve the brand mark's height even when their heading has no mark. */
  readonly layout?: 'page' | 'listing';
  /** A branded home keeps its heading accessible while its phone bar carries the visible wordmark. */
  readonly titleVisibility?: 'visible' | 'wide';
  /** An embedded notebook keeps its title below the host's section heading. */
  readonly level?: 1 | 2 | 3 | 4 | 5 | 6;
}) {
  const lineClass = lines === 'fields' ? pageHeading.line : undefined;
  const Heading = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  return (
    <header className={pageHeading.column}>
      <Heading
        className={pageHeading.title}
        data-layout={layout}
        data-level={level}
        data-visibility={titleVisibility}
      >
        <span className={lineClass}>
          {typeof title === 'string' && title.trim() === '' ? 'Untitled' : title}
        </span>
      </Heading>
      {(lede !== '' || lines === 'fields') && (
        <p className={pageHeading.lede} data-width={ledeWidth} data-lines={lines}>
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
    '&[data-level]:not([data-level="1"])': {fontSize: 'lede'},
    '&[data-layout=listing]': {
      display: 'flex',
      alignItems: 'center',
      minHeight: 'listingTitle'
    },
    '&[data-visibility=wide]': {
      narrowDown: {srOnly: true, minHeight: 'none'}
    }
  }),
  lede: css({
    maxWidth: 'lede',
    fontSize: 'lede',
    color: 'text.muted',
    overflowWrap: 'break-word',
    textWrap: 'wrap',
    '&[data-width=full]': {maxWidth: 'unset'},
    // A streamed paragraph can paint before its field span arrives.
    '&[data-lines=fields]': {minHeight: 'heroLine'}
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
