import type {ChartRedraw, FigureValue} from '#/schemas/displays.ts';

/** A bound redraw supplies every current axis map, never coordinates from the previous drawing. */
export function checkHasChartRedrawMap(binding: FigureValue['pick'], redraw: ChartRedraw): boolean {
  if (binding === undefined) {
    return true;
  }
  for (const channel of binding.channels) {
    if (channel === 'point' || channel === 'points') {
      continue;
    }
    const map = redraw.pickMap;
    if (map === undefined) {
      return false;
    }
    if (channel === 'color') {
      if (map.legend === undefined) {
        return false;
      }
      continue;
    }
    if (map[channel] === undefined) {
      return false;
    }
  }
  return true;
}
