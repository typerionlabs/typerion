import type {CSSProperties} from 'react';

import {Card, CardFrame} from '#/Card.tsx';
import type {CardProps} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';
import {cardGridLayout} from '#/cardGridLayout.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A streamed gallery whose complete text geometry reaches the parser before its visible cards. */
export function ReservedCardGrid({cards}: {readonly cards: readonly CardProps[]}) {
  return (
    <div className={container}>
      <div
        className={frame}
        style={
          {
            '--card-grid-rows': cards.length,
            '--card-grid-paired-rows': Math.ceil(cards.length / 2)
          } as CSSProperties
        }
      >
        <ul className={reservation} aria-hidden="true" inert>
          {cards.map(card => (
            <CardFrame
              key={card.href}
              title={card.title}
              description={card.description}
              hasPreview={card.preview !== undefined}
            />
          ))}
        </ul>
        <CardGrid>
          {cards.map(card => (
            <Card key={card.href} {...card} />
          ))}
        </CardGrid>
      </div>
    </div>
  );
}

/*
 * Styles.
 */

const container = css({containerType: 'inline-size'});

const frame = css({
  ...cardGridLayout,
  gridTemplateRows: 'repeat(var(--card-grid-rows), auto)',
  '@/cardPair': {
    gridTemplateRows: 'repeat(var(--card-grid-paired-rows), auto)'
  },
  '& > ul': {
    gridArea: '1 / 1 / -1 / -1',
    gridTemplateColumns: 'subgrid',
    gridTemplateRows: 'subgrid'
  }
});

// Both layers size the same tracks, including a taller neighbour that has not streamed in yet.
const reservation = css({
  ...cardGridLayout,
  visibility: 'hidden'
});
