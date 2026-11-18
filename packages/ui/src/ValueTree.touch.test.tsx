import '#/index.css';
import {useState} from 'react';
import type {ReactElement} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {tapFinger} from '#/pointer.fixture.ts';
import type {ValueTreeNode} from '#/types/valueTree.ts';
import {ValueTree} from '#/ValueTree.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;

const NODES: readonly ValueTreeNode[] = [
  {
    kind: 'value',
    id: 'hours',
    label: 'hours',
    separator: '=',
    preview: '[1, 2]',
    isExpandable: true,
    children: [
      {
        kind: 'value',
        id: 'hours/0',
        label: '0',
        separator: '=',
        preview: '1',
        isExpandable: false,
        children: []
      },
      {kind: 'note', id: 'hours/more', text: '… 3 more'}
    ]
  },
  {
    kind: 'value',
    id: 'count',
    label: 'count',
    separator: '=',
    preview: '2',
    isExpandable: false,
    children: []
  }
];

/*
 * Tests.
 */

test("a row that opens takes a finger's reach, and a tap opens it", async () => {
  const screen = await renderTree(<Inspector />);
  const hours = screen.getByRole('row', {name: /^hours/});

  expect(hours.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapFinger(hours.element());

  await expect.element(hours).toHaveAttribute('aria-expanded', 'true');
  await expect.element(screen.getByRole('row', {name: /^0/})).toBeVisible();
});

test('every row stands as tall at rest and in the tree, open or not, nested or a note, so nothing moves', async () => {
  const screen = await render(<Inspector />);
  const resting = [...screen.container.querySelectorAll('[role="listitem"]')].map(readHeight);
  await expect.element(screen.getByRole('treegrid')).toBeVisible();
  await tapFinger(screen.getByRole('row', {name: /^hours/}).element());
  await expect.element(screen.getByText('… 3 more')).toBeVisible();

  const rows = [...screen.container.querySelectorAll('[role="row"]')].map(readHeight);
  expect(resting).toHaveLength(2);
  expect(rows).toHaveLength(4);
  expect(new Set([...resting, ...rows])).toEqual(new Set([TOUCH_TARGET_PX]));
});

/*
 * Helpers.
 */

function readHeight(row: Element): number {
  return row.getBoundingClientRect().height;
}

/** Renders a tree and waits for it to take over from its rows at rest. */
async function renderTree(tree: ReactElement): Promise<Awaited<ReturnType<typeof render>>> {
  const screen = await render(tree);
  await expect.element(screen.getByRole('treegrid')).toBeVisible();
  return screen;
}

function Inspector() {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  return (
    <ValueTree
      aria-label="Exports"
      nodes={NODES}
      expandedIds={expandedIds}
      onExpandedChange={setExpandedIds}
    />
  );
}
