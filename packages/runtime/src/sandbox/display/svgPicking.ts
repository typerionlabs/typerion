/*
 * Picking along the axes of a chart drawn as SVG, as an Observable Plot figure is. The frame has no
 * scales of its own for an SVG, so the code that drew it sends a map of where its plot lies in the SVG's
 * own units and how each axis maps to them, and a pick is drawn and read through the SVG's scaling as
 * the page lays it out.
 */

import {attachPicking} from '#/sandbox/display/chartPicking.ts';
import type {
  AxisMap,
  ChartPicking,
  PickPanel,
  PickSurface,
  SeriesDragExtent,
  StepAt
} from '#/sandbox/display/chartPicking.ts';
import type {ChartPickPart, DisplayPick} from '#/schemas/chartPicks.ts';
import type {SvgAxisMap, SvgPickMap} from '#/schemas/displays.ts';

/*
 * Helpers.
 */

/**
 * Picking along an SVG chart's axes through `map`, its plot and axes in the SVG's own units. It has one
 * plot and no legend to pick from.
 * @sideEffect Adds a layer, a stylesheet and listeners until the returned controller is disposed.
 */
export function attachSvgPicking(
  root: HTMLElement,
  map: SvgPickMap,
  pick: DisplayPick,
  onPick: (pick: readonly ChartPickPart[]) => void,
  readStepped: () => StepAt | undefined
): ChartPicking {
  const surface: PickSurface = {
    panels: () => [readPanel(root, map)],
    legend: {
      categories: () => [],
      entries: () => [],
      listen: () => undefined,
      drag: {extent: (): SeriesDragExtent => 'box', crossed: () => []}
    }
  };
  return attachPicking(root, surface, pick, onPick, readStepped);
}

/**
 * An SVG chart's axis as picking sees it, through `toLocal`, which takes the SVG's units to the plot's
 * pixels.
 */
export function computeSvgAxisMap(axis: SvgAxisMap, toLocal: (at: number) => number): AxisMap {
  if (axis.kind === 'bands') {
    return {
      kind: 'bands',
      bands: axis.bands.map(band => {
        const [start, end] = [toLocal(band.start), toLocal(band.end)].toSorted((one, other) => one - other);
        return {category: band.category, start: start ?? 0, end: end ?? 0};
      })
    };
  }
  const warp = axis.scale === 'log' ? Math.log10 : (value: number): number => value;
  const unwarp =
    axis.scale === 'log' ? (value: number): number => 10 ** value : (value: number): number => value;
  const from = warp(axis.domain[0]);
  const to = warp(axis.domain[1]);
  const start = toLocal(axis.range[0]);
  const end = toLocal(axis.range[1]);
  return {
    kind: 'continuous',
    toPixel: value => start + ((warp(value) - from) / (to - from)) * (end - start),
    fromPixel: at => unwarp(from + ((at - start) / (end - start)) * (to - from))
  };
}

/** The chart's plot on screen, read as each gesture starts, since the page can scale the SVG at any time. */
function readPanel(root: HTMLElement, map: SvgPickMap): PickPanel {
  const start = toScreen(root, map.box.left, map.box.top);
  const end = toScreen(root, map.box.left + map.box.width, map.box.top + map.box.height);
  const box = new DOMRect(start.x, start.y, end.x - start.x, end.y - start.y);
  return {
    box,
    axis: channel => {
      const axis = map[channel];
      if (axis === undefined) {
        return undefined;
      }
      // A place along the axis in the SVG's units, on screen, from the plot's own edge.
      const toLocal = (at: number): number =>
        channel === 'x'
          ? toScreen(root, at, map.box.top).x - box.left
          : toScreen(root, map.box.left, at).y - box.top;
      return computeSvgAxisMap(axis, toLocal);
    }
  };
}

/** A point in the SVG's own units, on screen, through the SVG's scaling as the page lays it out. */
function toScreen(root: HTMLElement, x: number, y: number): DOMPoint {
  const matrix = root.querySelector('svg')?.getScreenCTM();
  if (matrix === null || matrix === undefined) {
    return new DOMPoint(x, y);
  }
  return new DOMPoint(x, y).matrixTransform(matrix);
}
