import {describe, expect, test, vi} from 'vite-plus/test';

import {
  attachVegaPicking,
  computeDragPart,
  findColorField,
  pickCategory
} from '#/sandbox/display/chartPicking.ts';
import type {SceneItem, VegaPickView} from '#/sandbox/display/chartPicking.ts';
import {readVegaEncoding} from '#/sandbox/display/vegaEncoding.ts';

describe('chart picking geometry', () => {
  test('discovers color and bins in nested compositions', () => {
    const spec = {
      facet: {field: 'group'},
      spec: {hconcat: [{layer: [{encoding: {color: {field: 'kind'}, x: {field: 'value', bin: true}}}]}]}
    };
    expect(findColorField(spec)).toBe('kind');
    expect(readVegaEncoding(spec, 'x')).toEqual({field: 'value', bin: true});
  });

  test('redraws a retained range after the SVG changes', async () => {
    const root = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '100');
    svg.setAttribute('height', '100');
    root.append(svg);
    document.body.append(root);
    const state = {factor: 1};
    const scale = Object.assign((value: unknown) => Number(value) * state.factor, {
      type: 'linear',
      domain: () => [0, 100],
      invert: (value: number) => value / state.factor
    });
    const view: VegaPickView = {
      scale: name => (name === 'x' ? scale : undefined),
      origin: () => [0, 0],
      padding: () => ({}),
      width: () => 100,
      height: () => 100,
      scenegraph: () => ({root: {}}),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    const picking = attachVegaPicking(
      root,
      view,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'x', extent: [0, 100]}]
      },
      undefined,
      () => {},
      () => undefined
    );
    try {
      picking.show([{kind: 'range', range: [10, 20]}]);
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.left).toBe('10px');
      state.factor = 2;
      svg.setAttribute('data-render', 'updated');
      await new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.left).toBe('20px');
      picking.show([{kind: 'range', range: [-10, 0.25]}]);
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.left).toBe('0px');
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.width).toBe('0.5px');
      picking.show([{kind: 'range', range: [60, 70]}]);
      expect(root.querySelector('[data-pick-box]')).toBeNull();
      picking.show([{kind: 'range', range: [50, 50]}]);
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.left).toBe('99px');
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.width).toBe('1px');
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('draws large sparse category intersections with bounded geometry', () => {
    const root = document.createElement('div');
    root.innerHTML = '<svg width="2000" height="2000"></svg>';
    document.body.append(root);
    const categories = Array.from({length: 2000}, (_, index) => `category ${index}`);
    const chosen = categories.filter((_, index) => index % 2 === 0);
    const state = {offset: 0};
    const positions = new Map(categories.map((category, index) => [category, index]));
    const scale = Object.assign((value: unknown) => (positions.get(String(value)) ?? 0) + state.offset, {
      type: 'band',
      domain: () => categories,
      bandwidth: () => 0.4
    });
    const view: VegaPickView = {
      scale: name => (name === 'x' || name === 'y' ? scale : undefined),
      origin: () => [0, 0],
      padding: () => ({}),
      width: () => 2000,
      height: () => 2000,
      scenegraph: () => ({root: {}}),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    const picking = attachVegaPicking(
      root,
      view,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['x', 'y'],
        axes: (['x', 'y'] as const).map(channel => ({
          kind: 'category' as const,
          channel,
          title: channel,
          categories,
          isOrdered: false
        }))
      },
      undefined,
      () => {},
      () => undefined
    );
    try {
      picking.show([
        {kind: 'categories', categories: chosen},
        {kind: 'categories', categories: chosen}
      ]);
      const layer = root.querySelector('[data-pick-layer]')!;
      expect(layer.querySelectorAll('*').length).toBeLessThan(10000);
      const clips = layer.querySelectorAll('clipPath');
      const covers = (clip: Element, x: number, y: number): boolean =>
        [...clip.querySelectorAll('rect')].some(rect => {
          const box = rect.getBBox();
          return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
        });
      expect([...clips].every(clip => covers(clip, 0.2, 0.2))).toBe(true);
      expect([...clips].every(clip => covers(clip, 1.5, 0.2))).toBe(false);
      expect([...clips].every(clip => covers(clip, 0.2, 1.5))).toBe(false);
      expect(layer.querySelector('[data-pick-fill]')).not.toBeNull();
      expect(layer.querySelectorAll('[data-pick-stroke]').length).toBeGreaterThan(0);
      state.offset = -0.25;
      picking.show([
        {kind: 'categories', categories: chosen},
        {kind: 'categories', categories: chosen}
      ]);
      const shiftedClips = layer.querySelectorAll('clipPath');
      expect(shiftedClips).toHaveLength(2);
      for (const clip of shiftedClips) {
        const rects = [...clip.querySelectorAll('rect')];
        expect(rects).toHaveLength(chosen.length);
        expect(
          rects.every(rect => {
            const box = rect.getBBox();
            return box.x >= 0 && box.y >= 0 && box.x + box.width <= 2000 && box.y + box.height <= 2000;
          })
        ).toBe(true);
        const first = rects[0]!.getBBox();
        expect(Math.min(first.width, first.height)).toBe(0.75);
      }
      state.offset = -2001;
      picking.show([
        {kind: 'categories', categories: chosen},
        {kind: 'categories', categories: chosen}
      ]);
      expect(layer.querySelector('[data-pick-fill]')).toBeNull();
      expect(layer.querySelector('[data-pick-box]')).toBeNull();
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('clamps zoomed brushes before drawing and reporting', () => {
    const root = document.createElement('div');
    root.innerHTML = '<svg width="100" height="100"></svg>';
    document.body.append(root);
    const state = {offset: 50};
    const scale = Object.assign((value: unknown) => Number(value) - state.offset, {
      type: 'linear',
      domain: () => [state.offset, state.offset + 100],
      invert: (value: number) => value + state.offset
    });
    const view: VegaPickView = {
      scale: name => (name === 'x' ? scale : undefined),
      origin: () => [0, 0],
      padding: () => ({}),
      width: () => 100,
      height: () => 100,
      scenegraph: () => ({root: {}}),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    const onPick = vi.fn();
    const picking = attachVegaPicking(
      root,
      view,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'x', extent: [0, 100]}]
      },
      undefined,
      onPick,
      () => undefined
    );
    const brush = (): void => {
      const box = root.querySelector('svg')!.getBoundingClientRect();
      root.dispatchEvent(
        new PointerEvent('pointerdown', {button: 0, clientX: box.left + 20, clientY: box.top + 20})
      );
      window.dispatchEvent(new PointerEvent('pointerup', {clientX: box.left + 80, clientY: box.top + 20}));
    };
    try {
      brush();
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'range', range: [70, 100]}]);
      expect(root.querySelector<HTMLElement>('[data-pick-box]')?.style.width).toBe('30px');
      state.offset = 120;
      brush();
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'all'}]);
      expect(root.querySelector('[data-pick-box]')).toBeNull();
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('normalizes mark categories like the color axis', () => {
    const root = document.createElement('div');
    root.innerHTML = '<svg width="100" height="100"></svg>';
    document.body.append(root);
    const date = new Date('2024-01-01T00:00:00Z');
    const scale = Object.assign(() => 0, {type: 'ordinal', domain: () => [true, date]});
    const listener: {click?: (event: Event, item: SceneItem | null) => void} = {};
    const view: VegaPickView = {
      scale: name => (name === 'color' ? scale : undefined),
      origin: () => [0, 0],
      padding: () => ({}),
      width: () => 100,
      height: () => 100,
      scenegraph: () => ({root: {}}),
      addEventListener: (_type, handler) => {
        listener.click = handler;
      },
      removeEventListener: () => {}
    };
    const onPick = vi.fn();
    const picking = attachVegaPicking(
      root,
      view,
      {
        controlId: 0,
        bindingId: 'binding',
        channels: ['color'],
        axes: [
          {
            kind: 'category',
            channel: 'color',
            title: 'color',
            categories: ['true', date.getTime()],
            isOrdered: false
          }
        ]
      },
      'group',
      onPick,
      () => undefined
    );
    try {
      listener.click?.(new MouseEvent('click'), {datum: {group: true}});
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'categories', categories: ['true']}]);
      listener.click?.(new MouseEvent('click'), {datum: {group: date}});
      expect(onPick).toHaveBeenLastCalledWith([{kind: 'categories', categories: [date.getTime()]}]);
    } finally {
      picking.dispose();
      root.remove();
    }
  });

  test('selects overlapping bands, including edges', () => {
    const axis = {
      kind: 'bands' as const,
      bands: [
        {category: 'a', start: 0, end: 10},
        {category: 'b', start: 12, end: 22},
        {category: 'c', start: 24, end: 34}
      ]
    };
    expect(computeDragPart(axis, [10, 24])).toEqual({kind: 'categories', categories: ['a', 'b', 'c']});
    expect(computeDragPart(axis, [11, 11])).toEqual({kind: 'all'});
  });

  test('sorts a reversed continuous scale before reporting its range', () => {
    const axis = {
      kind: 'continuous' as const,
      toPixel: (n: number) => 100 - n,
      fromPixel: (n: number) => 100 - n
    };
    expect(computeDragPart(axis, [10, 40])).toEqual({kind: 'range', range: [60, 90]});
  });

  test('snaps a brush to whole bins and preserves the open end', () => {
    const axis = {
      kind: 'continuous' as const,
      toPixel: (n: number) => n,
      fromPixel: (n: number) => n,
      bins: {edges: [0, 10, 20, 30], closed: 'start' as const}
    };
    expect(computeDragPart(axis, [3, 12])).toEqual({kind: 'range', range: [0, 20], open: 'end'});
  });

  test('shift-click removes a category from the all selection', () => {
    expect(pickCategory({kind: 'all'}, 'b', 'add', ['a', 'b', 'c'])).toEqual({
      kind: 'categories',
      categories: ['a', 'c']
    });
  });
});
