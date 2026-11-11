/*
 * A drawn Vega chart's marks on screen, read from its scene graph, for the keyboard and a tap to step
 * through: each mark's own details, or the fields its datum holds.
 */

import {
  computeDecimalsByField,
  computeTooltipLines,
  formatHoverNumber
} from '#/sandbox/display/chartHover.ts';
import type {HoverBox, HoverMark} from '#/sandbox/display/chartHover.ts';
import type {VegaView} from '#/sandbox/display/vegaLibrary.ts';

/*
 * Types.
 */

type SceneMark = {
  readonly marktype?: string;
  readonly role?: string;
  readonly items?: readonly SceneItem[];
};

type SceneItem = {
  readonly x?: number;
  readonly y?: number;
  /** A horizontal area's other edge, which a violin's outline runs between. */
  readonly x2?: number;
  readonly orient?: string;
  readonly width?: number;
  readonly height?: number;
  /** An arc's angles, clockwise from twelve o'clock, and its radii. */
  readonly startAngle?: number;
  readonly endAngle?: number;
  readonly innerRadius?: number;
  readonly outerRadius?: number;
  /** Where the item lies in its group, as Vega bounds it. */
  readonly bounds?: {readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number};
  readonly datum?: Readonly<Record<string, unknown>>;
  readonly _svg?: Element;
  readonly tooltip?: unknown;
  readonly items?: readonly SceneMark[];
};

type Violin = {readonly lines: readonly string[]; readonly box: HoverBox; readonly widest: number};

/*
 * Constants.
 */

/** A chart's data stays as drawn, so each view's field decimals are read once. */
const decimalsByView = new WeakMap<VegaView, ReadonlyMap<string, number>>();

/** `bounds` is the chart's SVG on screen, which the scene graph's places are inside. */
export function readVegaMarks(
  view: VegaView,
  bounds: DOMRect,
  rowField?: string,
  transform?: Readonly<Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>>
): readonly HoverMark[] {
  const decimals = readVegaDecimals(view);
  const visit = (mark: SceneMark, left: number, top: number): readonly HoverMark[] => {
    if (mark.marktype === 'group') {
      return (mark.items ?? []).flatMap(item =>
        (item.items ?? []).flatMap(child => visit(child, left + (item.x ?? 0), top + (item.y ?? 0)))
      );
    }
    if (mark.role !== 'mark') {
      return [];
    }
    const offsetLeft = transform === undefined ? bounds.left : 0;
    const offsetTop = transform === undefined ? bounds.top : 0;
    return readMarkItems(mark, offsetLeft + left, offsetTop + top, decimals, rowField);
  };
  const [left, top] = view.origin();
  const marks = visit(view.scenegraph().root as SceneMark, left, top);
  if (transform === undefined) {
    return marks;
  }
  return marks.map(mark => transformMark(mark, transform));
}

/*
 * Helpers.
 */

/**
 * Each field's decimals in a Vega chart's hover details, from the numbers that field holds across its marks.
 */
export function readVegaDecimals(view: VegaView): ReadonlyMap<string, number> {
  const known = decimalsByView.get(view);
  if (known !== undefined) {
    return known;
  }
  const details: unknown[] = [];
  const visit = (mark: SceneMark): void => {
    for (const item of mark.items ?? []) {
      for (const child of item.items ?? []) {
        visit(child);
      }
      if (mark.role === 'mark' && item.datum !== undefined) {
        details.push(item.tooltip ?? readPlainFields(item.datum));
      }
    }
  };
  visit(view.scenegraph().root as SceneMark);
  const decimals = computeDecimalsByField(details);
  decimalsByView.set(view, decimals);
  return decimals;
}

/**
 * A violin's details, from its outline's points: the categories they share, and the span of the value
 * its outline runs along, the one whose order follows the points' height. Its box is in the scene's
 * own units.
 */
function readViolinMark(
  items: readonly SceneItem[],
  decimals: ReadonlyMap<string, number>
): Violin | undefined {
  const details = items.flatMap(item =>
    typeof item.tooltip === 'object' && item.tooltip !== null && item.y !== undefined
      ? [{item, tooltip: item.tooltip as Readonly<Record<string, unknown>>}]
      : []
  );
  const first = details[0];
  if (first === undefined) {
    return undefined;
  }
  const categories = Object.entries(first.tooltip).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${key}: ${value}`] : []
  );
  // The value along the violin rises as its points do, which a stacked width does not.
  const along = Object.keys(first.tooltip)
    .filter(key => typeof first.tooltip[key] === 'number')
    .map(key => ({
      key,
      agreement: computeOrderAgreement(details.map(({item, tooltip}) => [item.y ?? 0, tooltip[key]]))
    }))
    .toSorted((one, other) => other.agreement - one.agreement)[0]?.key;
  if (along === undefined) {
    return undefined;
  }
  const values = details
    .map(({tooltip}) => tooltip[along])
    .filter((value): value is number => typeof value === 'number');
  const span = `${formatHoverNumber(Math.min(...values), decimals.get(along))} – ${formatHoverNumber(Math.max(...values), decimals.get(along))}`;
  const lefts = details.map(({item}) => Math.min(item.x ?? 0, item.x2 ?? item.x ?? 0));
  const rights = details.map(({item}) => Math.max(item.x ?? 0, item.x2 ?? item.x ?? 0));
  const ys = details.map(({item}) => item.y ?? 0);
  const widths = details.map((_, index) => (rights[index] ?? 0) - (lefts[index] ?? 0));
  return {
    lines: [...categories, `${along}: ${span}`],
    box: {
      left: Math.min(...lefts),
      top: Math.min(...ys),
      right: Math.max(...rights),
      bottom: Math.max(...ys)
    },
    widest: ys[widths.indexOf(Math.max(...widths))] ?? 0
  };
}

/** A violin's mark on screen, its box moved by its group's place. */
function placeViolin(violin: Violin, left: number, top: number): HoverMark {
  const box = {
    left: violin.box.left + left,
    top: violin.box.top + top,
    right: violin.box.right + left,
    bottom: violin.box.bottom + top
  };
  return {x: (box.left + box.right) / 2, y: violin.widest + top, lines: violin.lines, box};
}

/** How often each next pair of values moves the same way as its height, from 0 to 1, in either sense. */
function computeOrderAgreement(pairs: readonly (readonly [number, unknown])[]): number {
  const steps = pairs.slice(1).map(([height, value], index) => {
    const [lastHeight, lastValue] = pairs[index] ?? [height, value];
    return typeof value === 'number' && typeof lastValue === 'number'
      ? Math.sign(height - lastHeight) * Math.sign(value - lastValue)
      : 0;
  });
  return steps.length === 0 ? 0 : Math.abs(steps.reduce((sum, step) => sum + step, 0)) / steps.length;
}

/**
 * A mark's items on screen, from its group's corner. A horizontal area is a violin: one mark, at its
 * widest, saying what it covers.
 */
function readMarkItems(
  mark: SceneMark,
  left: number,
  top: number,
  decimals: ReadonlyMap<string, number>,
  rowField: string | undefined
): readonly HoverMark[] {
  const items = (mark.items ?? []).filter(item => item.datum !== undefined);
  if (mark.marktype === 'area' && items[0]?.orient === 'horizontal') {
    const violin = readViolinMark(mark.items ?? [], decimals);
    return violin === undefined ? [] : [placeViolin(violin, left, top)];
  }
  return items.flatMap(item => {
    const lines =
      computeTooltipLines(item.tooltip, decimals) ??
      computeTooltipLines(readPlainFields(item.datum ?? {}), decimals);
    if (lines === undefined && rowField === undefined) {
      return [];
    }
    return [placeMarkItem(mark.marktype, item, left, top, lines ?? [], rowField)];
  });
}

function placeMarkItem(
  marktype: string | undefined,
  item: SceneItem,
  left: number,
  top: number,
  lines: readonly string[],
  rowField: string | undefined
): HoverMark {
  const geometry = placeVegaItem(marktype, item, left, top);
  const placed = placeShape();
  function placeShape(): HoverMark {
    if (item._svg === undefined) {
      return {...geometry, lines};
    }
    return {...geometry, lines, shape: item._svg};
  }
  const index = rowField === undefined ? undefined : item.datum?.[rowField];
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) {
    return placed;
  }
  return {...placed, point: {series: 0, index}};
}

/**
 * Where a Vega item lies on screen, from its group's corner: a bar's top middle with its rectangle, a
 * slice's middle, halfway out along its arc, a shape's middle within its bounds, or a point's place.
 */
function placeVegaItem(
  marktype: string | undefined,
  item: SceneItem,
  left: number,
  top: number
): Pick<HoverMark, 'x' | 'y' | 'box'> {
  const corner = {x: left + (item.x ?? 0), y: top + (item.y ?? 0)};
  if (marktype === 'rect') {
    return placeRect(item, corner);
  }
  if (marktype === 'arc') {
    return placeArc(item, corner);
  }
  const isShape = marktype === 'shape' || marktype === 'path';
  if (isShape && item.bounds !== undefined) {
    const {x1, y1, x2, y2} = item.bounds;
    return {x: left + (x1 + x2) / 2, y: top + (y1 + y2) / 2};
  }
  return {x: corner.x + (item.width ?? 0) / 2, y: corner.y};
}

function placeRect(
  item: SceneItem,
  {x, y}: {readonly x: number; readonly y: number}
): Pick<HoverMark, 'x' | 'y' | 'box'> {
  const width = item.width ?? 0;
  return {x: x + width / 2, y, box: computeRectBox(x, y, width, item.height ?? 0)};
}

function placeArc(
  item: SceneItem,
  {x, y}: {readonly x: number; readonly y: number}
): Pick<HoverMark, 'x' | 'y'> {
  const angle = ((item.startAngle ?? 0) + (item.endAngle ?? 0)) / 2;
  const radius = ((item.innerRadius ?? 0) + (item.outerRadius ?? 0)) / 2;
  return {x: x + radius * Math.sin(angle), y: y - radius * Math.cos(angle)};
}

/** A Vega bar's rectangle, whose width or height runs back from its corner when it is negative. */
function computeRectBox(x: number, y: number, width: number, height: number): HoverBox {
  return {
    left: Math.min(x, x + width),
    top: Math.min(y, y + height),
    right: Math.max(x, x + width),
    bottom: Math.max(y, y + height)
  };
}

/** A datum's own fields, past the ones Vega adds for itself. */
function readPlainFields(datum: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(datum).filter(
      ([key, value]) => !key.startsWith('_') && (typeof value !== 'object' || value instanceof Date)
    )
  );
}

/** SVG screen matrices may expose only affine coefficients, without point-transform methods. */
function transformMark(
  mark: HoverMark,
  transform: Readonly<Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>>
): HoverMark {
  const {a, b, c, d, e, f} = transform;
  const x = a * mark.x + c * mark.y + e;
  const y = b * mark.x + d * mark.y + f;
  if (mark.box === undefined) {
    return {...mark, x, y};
  }
  const {left, right, top, bottom} = mark.box;
  const leftX = a * left;
  const rightX = a * right;
  const topX = c * top;
  const bottomX = c * bottom;
  const leftY = b * left;
  const rightY = b * right;
  const topY = d * top;
  const bottomY = d * bottom;
  return {
    ...mark,
    x,
    y,
    box: {
      left: Math.min(leftX, rightX) + Math.min(topX, bottomX) + e,
      right: Math.max(leftX, rightX) + Math.max(topX, bottomX) + e,
      top: Math.min(leftY, rightY) + Math.min(topY, bottomY) + f,
      bottom: Math.max(leftY, rightY) + Math.max(topY, bottomY) + f
    }
  };
}
