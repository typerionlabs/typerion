import {Card, CardGrid} from '@typerionlabs/ui';
import {useId} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type IndexSection = {
  readonly heading: string;
  readonly cards: readonly {readonly href: string; readonly title: string; readonly summary: string}[];
};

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
          <Card key={card.href} href={card.href} title={card.title} description={card.summary} />
        ))}
      </CardGrid>
    </section>
  );
}

/*
 * Styles.
 */

const sectionStyle = css({display: 'flex', flexDirection: 'column', gap: 'libraryIndex.gap'});

const heading = css({
  margin: 'none',
  fontFamily: 'heading',
  fontWeight: 'heading',
  fontSize: 'libraryIndex.heading',
  lineHeight: 'libraryIndex.heading'
});
