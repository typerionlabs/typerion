import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import type {CSSProperties} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {computePointAlong, dragMouse} from '#/pointer.fixture.ts';
import {ResizeHandle} from '#/ResizeHandle.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Layer = {backendNodeId?: number; width: number};
type LayerTreeEvent = {layers?: Layer[]};

/*
 * Tests.
 */

test('the separator names its controlled column and supports bounded keyboard resizing with visible focus', async () => {
  const screen = await render(<HandleDemo />);
  const handle = screen.getByRole('separator', {name: 'Resize sidebar'});
  await userEvent.tab();
  await expect.element(handle).toHaveFocus();
  expect(getComputedStyle(handle.element()).outlineStyle).toBe('solid');
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(handle).toHaveAttribute('aria-valuenow', '304');
  await userEvent.keyboard('{ArrowLeft}{Home}{ArrowLeft}');
  await expect.element(handle).toHaveAttribute('aria-valuenow', '232');
  await userEvent.keyboard('{End}{ArrowRight}');
  await expect.element(handle).toHaveAttribute('aria-valuenow', '420');
  await expect.element(handle).toHaveAttribute('aria-orientation', 'vertical');
  await expect.element(handle).toHaveAttribute('aria-valuemin', '232');
  await expect.element(handle).toHaveAttribute('aria-valuemax', '420');
  await expect.element(handle).toHaveAttribute('aria-controls', 'column');
  expect((await axe.run(screen.container, {rules: {region: {enabled: false}}})).violations).toEqual([]);
});

test('real pointer moves resize live, preserve overshoot for snap, and release selection and scrolling', async () => {
  const resize = vi.fn();
  const screen = await render(<HandleDemo onResize={resize} />);
  const handle = screen.getByRole('separator', {name: 'Resize sidebar'});
  const start = computePointAlong(handle.element(), 0.5);
  const scroll = {x: window.scrollX, y: window.scrollY};
  await dragMouse(start, {x: start.x + 100, y: start.y});
  await expect.element(handle).toHaveAttribute('aria-valuenow', '388');
  const next = computePointAlong(handle.element(), 0.5);
  await dragMouse(next, {x: next.x - 320, y: next.y});
  expect(resize).toHaveBeenLastCalledWith(68, 'pointer');
  await expect.element(handle).toHaveAttribute('aria-valuenow', '232');
  expect(window.getSelection()?.toString()).toBe('');
  expect({x: window.scrollX, y: window.scrollY}).toEqual(scroll);
  expect(document.body.style.userSelect).not.toBe('none');
  expect(document.body.style.cursor).not.toBe('col-resize');
});

test('the overhanging half stays off the owner layer, so nothing paints beside the owner', async () => {
  const screen = await render(<HandleDemo />);
  await expect.element(screen.getByRole('separator', {name: 'Resize sidebar'})).toBeVisible();
  const column = document.getElementById('column')!;
  const layer = await readOwnLayer(column);
  expect(layer.width).toBe(column.getBoundingClientRect().width);
});

/*
 * Helpers.
 */

function HandleDemo({onResize}: {onResize?: (width: number, source: 'pointer' | 'keyboard') => void}) {
  const [width, setWidth] = useState(288);
  return (
    <div
      id="column"
      className={css({
        position: 'relative',
        width: 'var(--demo-width)',
        height: 'sidePanel',
        backgroundColor: 'surface'
      })}
      // Composited like the sticky sidebar, whose layer the handle would otherwise widen.
      style={{'--demo-width': `${width}px`, willChange: 'transform'} as CSSProperties}
    >
      <p>Notebook navigation</p>
      <ResizeHandle
        label="Resize sidebar"
        controls="column"
        value={width}
        min={232}
        max={420}
        step={16}
        onResize={(next, source) => {
          onResize?.(next, source);
          setWidth(Math.min(420, Math.max(232, next)));
        }}
      />
    </div>
  );
}

/**
 * Reads the compositor layer that `element` owns, through Chromium's layer tree.
 * @sideEffect Enables and disables layer tracking in the browser.
 */
async function readOwnLayer(element: HTMLElement): Promise<Layer> {
  const session = cdp();
  const owned: Layer[] = [];
  const onChange = async (event: LayerTreeEvent): Promise<void> => {
    for (const layer of event.layers ?? []) {
      if (layer.backendNodeId === undefined) {
        continue;
      }
      const {node} = await session.send('DOM.describeNode', {backendNodeId: layer.backendNodeId});
      if (readAttribute(node.attributes ?? [], 'id') === element.id) {
        owned.push(layer);
      }
    }
  };
  session.on('LayerTree.layerTreeDidChange', onChange);
  await session.send('LayerTree.enable');
  try {
    await expect.poll(() => owned.length, {message: `a layer owned by #${element.id}`}).toBeGreaterThan(0);
    return owned[0]!;
  } finally {
    session.off('LayerTree.layerTreeDidChange', onChange);
    await session.send('LayerTree.disable');
  }
}

function readAttribute(attributes: readonly string[], name: string): string | undefined {
  const index = attributes.indexOf(name);
  return index % 2 === 0 ? attributes[index + 1] : undefined;
}
