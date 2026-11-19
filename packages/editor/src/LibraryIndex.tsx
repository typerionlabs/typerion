import {Card, CardGrid} from '@typerionlabs/ui';
import {useId} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type IndexSection = {
  readonly heading: string;
  readonly cards: readonly {
    readonly href: string;
    readonly title: string;
    readonly summary: string;
    /**
     * Where the card's preview picture is served, in each theme:
     * its file, and a `srcset` that also offers a smaller copy.
     */
    readonly preview?:
      | Readonly<Record<'light' | 'dark', {readonly src: string; readonly srcSet: string}>>
      | undefined;
  }[];
};

/*
 * Constants.
 */

/** The size a preview is drawn at, which holds its shape before it arrives. */
const PREVIEW_SIZE = {width: 1200, height: 630};

/**
 * The width a card is drawn at: two to a row from a desktop width, where the page's measure caps it, and
 * one to a row below that, capped at a phone's width.
 */
const PREVIEW_SIZES = '(min-width: 1024px) 576px, 360px';

/*
 * Components.
 */

/**
 * Everything a front page lists, by section in the order given, one card each. A section with no cards
 * isn't shown, so a heading never stands over nothing.
 */
export function LibraryIndex({sections}: {readonly sections: readonly IndexSection[]}) {
  return sections
    .filter(section => section.cards.length > 0)
    .map(section => <IndexSectionView key={section.heading} section={section} />);
}

function IndexSectionView({section}: {readonly section: IndexSection}) {
  const headingId = useId();
  return (
    <section className={sectionStyle} aria-labelledby={headingId}>
      <h2 id={headingId} className={heading}>
        {section.heading}
      </h2>
      <CardGrid>
        {section.cards.map(card => (
          <Card
            key={card.href}
            href={card.href}
            title={card.title}
            description={card.summary}
            preview={card.preview === undefined ? undefined : <CardPreview preview={card.preview} />}
          />
        ))}
      </CardGrid>
    </section>
  );
}

/**
 * A card's preview in each theme, of which the page's own shows. Each loads only once shown and near the
 * screen, so a reader downloads one theme's. The card's title names it, so the picture is decorative.
 */
function CardPreview({preview}: {readonly preview: NonNullable<IndexSection['cards'][number]['preview']>}) {
  return (
    <>
      <img
        className={lightPreview}
        src={preview.light.src}
        srcSet={preview.light.srcSet}
        sizes={PREVIEW_SIZES}
        alt=""
        loading="lazy"
        decoding="async"
        {...PREVIEW_SIZE}
      />
      <img
        className={darkPreview}
        src={preview.dark.src}
        srcSet={preview.dark.srcSet}
        sizes={PREVIEW_SIZES}
        alt=""
        loading="lazy"
        decoding="async"
        {...PREVIEW_SIZE}
      />
    </>
  );
}

/*
 * Styles.
 */

/** Hidden in the dark theme, whether the reader chose it or their system did and they chose neither. */
const lightPreview = css({
  _dark: {display: 'none'},
  _osDark: {':root:not(.light) &': {display: 'none'}}
});

/** The other way round. */
const darkPreview = css({
  display: 'none',
  _dark: {display: 'block'},
  _osDark: {':root:not(.light) &': {display: 'block'}}
});

const sectionStyle = css({display: 'flex', flexDirection: 'column', gap: 'libraryIndex.gap'});

const heading = css({
  margin: 'none',
  fontFamily: 'heading',
  fontWeight: 'heading',
  fontSize: 'libraryIndex.heading',
  lineHeight: 'libraryIndex.heading'
});
