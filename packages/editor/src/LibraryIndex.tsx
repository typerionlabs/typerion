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
    /** Where the card's preview picture is served, in each theme. */
    readonly preview?: {readonly light: string; readonly dark: string} | undefined;
  }[];
};

/*
 * Constants.
 */

/** The size a preview is drawn at, which holds its shape before it arrives. */
const PREVIEW_SIZE = {width: 1200, height: 630};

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
function CardPreview({preview}: {readonly preview: {readonly light: string; readonly dark: string}}) {
  return (
    <>
      <img
        className={lightPreview}
        src={preview.light}
        alt=""
        loading="lazy"
        decoding="async"
        {...PREVIEW_SIZE}
      />
      <img
        className={darkPreview}
        src={preview.dark}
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
