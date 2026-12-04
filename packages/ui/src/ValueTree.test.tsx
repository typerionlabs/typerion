import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import type {ReactElement} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {createLazyPart} from '#/lazyPart.ts';
import {computePointAlong, pressMouse, releaseMouse} from '#/pointer.fixture.ts';
import type {ValueTreeNode} from '#/types/valueTree.ts';
import {LazyValueTree, ValueTree} from '#/ValueTree.tsx';

/*
 * Constants.
 */

const HOSTILE_PREVIEW = '"<img src=x onerror=alert(1)>"';

const NODES: readonly ValueTreeNode[] = [
  {
    kind: 'value',
    id: 'forecast',
    label: 'forecast',
    separator: '=',
    preview: '{city: "Seattle", hours: [1, 2]}',
    isExpandable: true,
    children: [
      {
        kind: 'value',
        id: 'forecast/0',
        label: 'city',
        separator: '=',
        preview: '{name: "Seattle"}',
        isExpandable: true,
        children: [
          {
            kind: 'value',
            id: 'forecast/0/0',
            label: 'name',
            separator: '=',
            preview: '"Seattle"',
            isExpandable: false,
            children: []
          }
        ]
      },
      {
        kind: 'value',
        id: 'forecast/1',
        label: 'html',
        separator: '=',
        preview: HOSTILE_PREVIEW,
        isExpandable: false,
        children: []
      },
      {kind: 'note', id: 'forecast/more', text: '… 3 more'}
    ]
  },
  {
    kind: 'value',
    id: 'count',
    label: 'count',
    separator: '=',
    preview: '48',
    isExpandable: false,
    children: []
  },
  {
    kind: 'value',
    id: 'zone',
    label: 'zone',
    separator: '=',
    preview: '"PST"',
    isExpandable: false,
    children: []
  },
  {
    kind: 'value',
    id: 'byKey',
    label: '"a"',
    separator: '=>',
    preview: '{b: 1}',
    isExpandable: false,
    children: []
  }
];

/*
 * Tests.
 */

test('a press on a resting row opens it and loads the tree, which draws it open', async () => {
  const screen = await render(<Inspector />);

  // At once, as the tree may take the rows' place as soon as they near the screen.
  (screen.getByRole('button', {name: /^forecast = /}).element() as HTMLButtonElement).click();

  await expect.element(screen.getByRole('row', {name: /^forecast/})).toHaveAttribute('aria-expanded', 'true');
  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
});

test('a resting row holding the focus hands it to the same row in the tree as the tree arrives', async () => {
  const tree = holdTree(['loads']);
  const screen = await render(<Inspector part={tree.part} />);
  const opener = screen.getByRole('button', {name: /^forecast = /});
  (opener.element() as HTMLButtonElement).focus();

  tree.release(0);

  await expect.element(screen.getByRole('row', {name: /^forecast/})).toHaveFocus();
});

test('a press the tree arrives in the middle of still opens its row as it ends', async () => {
  const tree = holdTree(['loads']);
  const screen = await render(<Inspector part={tree.part} />);
  const onRow = computePointAlong(screen.getByRole('button', {name: /^forecast = /}).element(), 1 / 2);

  await pressMouse(onRow);
  tree.release(0);
  await expect.element(screen.getByRole('treegrid')).toBeVisible();
  await releaseMouse(onRow);

  await expect.element(screen.getByRole('row', {name: /^forecast/})).toHaveAttribute('aria-expanded', 'true');
});

test('a press while a load is failing loads the tree anew, which draws the row open', async () => {
  const tree = holdTree(['fails', 'loads', 'loads']);
  tree.release(1);
  tree.release(2);
  const screen = await render(<Inspector part={tree.part} />);
  await expect.poll(() => tree.loads.count).toBe(1);

  (screen.getByRole('button', {name: /^forecast = /}).element() as HTMLButtonElement).click();
  tree.release(0);

  await expect.element(screen.getByRole('row', {name: /^forecast/})).toHaveAttribute('aria-expanded', 'true');
  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
});

test('before hydration a row offers no way to open it, and after it offers one in the same box', async () => {
  const server = renderOnServer(<Inspector />);
  const row = queryServerElement<HTMLElement>(server.container, '[aria-label^="forecast = "]');
  const before = row.getBoundingClientRect();

  expect(row.querySelector('button, svg')).toBeNull();
  await server.hydrate();

  const woken = server.container.querySelector('[role="listitem"][data-has-child-items]')!;
  await expect.poll(() => woken.querySelector('svg') !== null).toBe(true);
  expect(woken.getBoundingClientRect()).toEqual(before);
});

test('a keyboard opens, walks and closes a value with the arrow keys, Home, End and typed letters', async () => {
  const screen = await renderTree(<Inspector />);
  const forecast = screen.getByRole('row', {name: /^forecast/});

  await userEvent.keyboard('{Tab}');
  await expect.element(forecast).toHaveFocus();
  await expect.element(forecast).toHaveAttribute('aria-expanded', 'false');
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(forecast).toHaveAttribute('aria-expanded', 'true');
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(screen.getByRole('row', {name: /^city/})).toHaveFocus();
  await userEvent.keyboard('{End}');
  await expect.element(screen.getByRole('row', {name: /^"a"/})).toHaveFocus();
  await userEvent.keyboard('{Home}');
  await expect.element(forecast).toHaveFocus();
  await userEvent.keyboard('c');
  await expect.element(screen.getByRole('row', {name: /^city/})).toHaveFocus();
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
  await expect.element(forecast).toHaveFocus();
  await expect.element(forecast).toHaveAttribute('aria-expanded', 'false');
  await expect.element(screen.getByRole('row', {name: /^city/})).not.toBeInTheDocument();
});

test('a press on a row opens it and another closes it, and a leaf row does nothing', async () => {
  const screen = await renderTree(<Inspector />);
  const forecast = screen.getByRole('row', {name: /^forecast/});

  await userEvent.click(forecast);
  await expect.element(forecast).toHaveAttribute('aria-expanded', 'true');
  await expect.element(screen.getByText('… 3 more')).toBeVisible();
  await userEvent.click(screen.getByRole('row', {name: /^count/}));
  await expect.element(screen.getByRole('row', {name: /^count/})).not.toHaveAttribute('aria-expanded');
  await userEvent.click(forecast);

  await expect.element(forecast).toHaveAttribute('aria-expanded', 'false');
});

test('a preview that reads as markup shows as its text, and the open tree passes axe', async () => {
  const screen = await renderTree(<Inspector initial={new Set(['forecast'])} />);

  await expect.element(screen.getByText(HOSTILE_PREVIEW)).toBeVisible();
  expect(screen.container.querySelector('img')).toBeNull();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test("a map's entry reads its key leading to its value, once, as the row shows it", async () => {
  const screen = await renderTree(<Inspector />);
  const entry = screen.getByRole('row', {name: '"a" => {b: 1}', exact: true});

  await expect.element(entry).toBeVisible();
  const label = entry.element().querySelector('[data-separator]');
  expect(getComputedStyle(label!, '::after').content).toBe('" =>"');
});

test('a leaf row never takes the hover tint, though a row that opens does', async () => {
  const screen = await renderTree(<Inspector />);
  const leaf = screen.getByRole('row', {name: /^count/}).element();
  const opener = screen.getByRole('row', {name: /^forecast/}).element();

  // As React Aria marks a hovered row, whichever row it is.
  leaf.setAttribute('data-hovered', 'true');
  opener.setAttribute('data-hovered', 'true');

  expect(getComputedStyle(leaf).backgroundImage).toBe('none');
  expect(getComputedStyle(opener).backgroundImage).not.toBe('none');
});

test.each([
  ['closed', new Set<string>(), NODES.length],
  ['left open', new Set(['forecast']), NODES.length + 3],
  ['left open two levels down', new Set(['forecast', 'forecast/0']), NODES.length + 4]
])(
  'rows at rest %s stand where the tree draws them, at its levels, so nothing moves as it takes over',
  async (_, initial, count) => {
    const tree = holdTree(['loads']);
    const screen = await render(<Inspector initial={initial} part={tree.part} />);
    const resting = readRowBoxes(screen.container, 'listitem');
    const restingLevels = readRowLevels(screen.container, 'listitem');
    tree.release(0);
    await expect.element(screen.getByRole('treegrid')).toBeVisible();

    expect(resting).toHaveLength(count);
    expect(readRowBoxes(screen.container, 'row')).toEqual(resting);
    expect(readRowLevels(screen.container, 'row')).toEqual(restingLevels);
  }
);

test.each([
  ['closed', new Set<string>()],
  ['left open', new Set(['forecast'])],
  ['left open two levels down', new Set(['forecast', 'forecast/0'])]
])(
  'rows at rest %s hold their height until the tree has drawn its rows, so no frame moves',
  async (_, initial) => {
    const tree = holdTree(['loads']);
    const screen = await render(<Inspector initial={initial} part={tree.part} />);
    const host = screen.container.firstElementChild;
    if (host === null) {
      throw new Error('The value tree rendered nothing.');
    }
    const restingHeight = host.getBoundingClientRect().height;
    expect((await axe.run(host)).violations).toEqual([]);
    // Measured after every change to the DOM, before any frame can paint it, so a collapse that a fast
    // machine paints over in time still shows.
    const heights: number[] = [];
    const observer = new MutationObserver(() => heights.push(host.getBoundingClientRect().height));
    observer.observe(host, {childList: true, subtree: true, attributes: true});

    tree.release(0);
    await expect.element(screen.getByRole('treegrid')).toBeVisible();
    observer.disconnect();

    expect(heights.length).toBeGreaterThan(0);

    expect(new Set(heights)).toEqual(new Set([restingHeight]));
  }
);

/*
 * Helpers.
 */

/** Each row's level, as a screen reader hears it. */
function readRowLevels(container: Element, role: 'listitem' | 'row'): (string | null)[] {
  return [...container.querySelectorAll(`[role="${role}"]`)].map(row => row.getAttribute('aria-level'));
}

/** Each row's box and its key's, which a shift would move. */
function readRowBoxes(container: Element, role: 'listitem' | 'row'): string[] {
  return [...container.querySelectorAll(`[role="${role}"]`)].map(row => {
    const label = row.querySelector('[data-separator]') ?? row;
    return [row.getBoundingClientRect(), label.getBoundingClientRect()]
      .map(box => `${box.x},${box.y},${box.width},${box.height}`)
      .join(' ');
  });
}

/** Renders a tree and waits for it to take over from its rows at rest. */
async function renderTree(tree: ReactElement): Promise<Awaited<ReturnType<typeof render>>> {
  const screen = await render(tree);
  await expect.element(screen.getByRole('treegrid')).toBeVisible();
  return screen;
}

function Inspector({
  initial = new Set<string>(),
  part
}: {
  initial?: ReadonlySet<string>;
  /** Where the tree loads from, when a test holds or fails its load. */
  part?: Parameters<typeof LazyValueTree>[0]['part'];
}) {
  const [expandedIds, setExpandedIds] = useState(initial);
  const props = {'aria-label': 'Exports', nodes: NODES, expandedIds, onExpandedChange: setExpandedIds};
  return part === undefined ? <ValueTree {...props} /> : <LazyValueTree {...props} part={part} />;
}

/** A tree loaded from the real module, as each of `outcomes` says in turn, once the test lets it. */
function holdTree(outcomes: readonly ('fails' | 'loads')[]) {
  const gates = outcomes.map(() => createGate());
  const loads = {count: 0};
  const part = createLazyPart(async () => {
    const index = loads.count;
    loads.count += 1;
    await gates[index]?.promise;
    if (outcomes[index] === 'fails') {
      throw new Error('The chunk is gone.');
    }
    return (await import('#/ValueTreeGrid.tsx')).ValueTreeGrid;
  });
  return {part, loads, release: (index: number) => gates[index]?.open()};
}

function createGate(): {promise: Promise<void>; open: () => void} {
  const gate = {open: () => undefined as void};
  const promise = new Promise<void>(resolve => {
    gate.open = resolve;
  });
  return {promise, open: () => gate.open()};
}
