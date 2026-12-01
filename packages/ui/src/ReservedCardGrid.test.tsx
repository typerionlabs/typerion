import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import type {CardProps} from '#/Card.tsx';
import {Card} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';
import {ReservedCardGrid} from '#/ReservedCardGrid.tsx';

/*
 * Constants.
 */

const CARDS: readonly CardProps[] = [
  {href: '/a', title: 'A', description: 'A short description.', preview: <span />},
  {
    href: '/b',
    title: 'A title long enough to wrap onto another line on a narrow screen',
    description: 'A description long enough to fill all three lines, even on a wide card. '.repeat(3),
    preview: <span />
  },
  {href: '/c', title: 'C', description: 'A third card.', preview: <span />},
  {href: '/d', title: 'D', description: 'A fourth card.', preview: <span />},
  {href: '/e', title: 'E', description: 'An odd final card.'}
];

/*
 * Tests.
 */

test.each([960, 716, 715, 390, 320])(
  'every streamed card prefix keeps the final grid and first row at %i px',
  async width => {
    await page.viewport(width, 1000);
    const reference = await render(
      <CardGrid>
        {CARDS.map(card => (
          <Card key={card.href} {...card} />
        ))}
      </CardGrid>
    );
    await document.fonts.ready;
    const expectedGrid = reference.container.querySelector('.ty-card-grid')!.getBoundingClientRect();
    const expectedFirst = reference.getByRole('listitem').elements()[0]!.getBoundingClientRect();
    await reference.unmount();
    const screen = await render(<ReservedCardGrid cards={CARDS} />);
    await document.fonts.ready;
    const grid = screen.container.querySelector('.ty-card-grid')!;
    const children = [...grid.children];
    const finalGrid = grid.getBoundingClientRect().toJSON();
    const finalFirst = children[0]!.getBoundingClientRect().toJSON();
    expect(finalGrid.height).toBe(expectedGrid.height);
    expect(finalFirst.height).toBe(expectedFirst.height);
    grid.replaceChildren();
    try {
      for (const child of children) {
        grid.append(child);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        expect(grid.getBoundingClientRect().toJSON()).toEqual(finalGrid);
        expect(children[0]!.getBoundingClientRect().toJSON()).toEqual(finalFirst);
      }
    } finally {
      grid.replaceChildren(...children);
    }
    expect(
      screen
        .getByRole('link')
        .elements()
        .map(link => link.getAttribute('href'))
    ).toEqual(CARDS.map(card => card.href));
    expect((await axe.run(screen.container)).violations).toEqual([]);
  }
);
