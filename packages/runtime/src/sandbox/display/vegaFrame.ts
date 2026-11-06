/*
 * A chart whose plots keep their size as their data moves. Vega lays a chart out around the bounds of
 * everything it draws, so a mark reaching past a plot's edge, as a point a slider moves to the end of
 * its axis, narrows the plot and moves its axes, and in a chart of several views moves the views beside
 * it. Here a fixed margin around each plot always counts toward those bounds, and each mark draws only
 * within it: a mark at the edge draws whole, and the layout never changes with where the data lies.
 */

/*
 * Types.
 */

type VegaMark = Record<string, unknown>;

/** A plot's width and height, as Vega expressions: the signals Vega-Lite sizes it by. */
type PlotSize = {readonly width: string; readonly height: string};

/*
 * Constants.
 */

/** How far past a plot a mark may draw: a point of Vega-Lite's size 200, or a thick line's end. */
const PLOT_MARGIN_PX = 8;

/** A single view's plot, sized by the chart's own signals. */
const VIEW_SIZE: PlotSize = {width: 'width', height: 'height'};

/**
 * The style Vega-Lite gives the group of each view in a chart of several: a concat's, repeat's or facet's.
 */
const CELL_STYLE = 'cell';

/*
 * Helpers.
 */

/**
 * `spec` with each plot's frame held: a single view's, whose marks Vega-Lite puts at the top, and each
 * view's of a concat, repeat or facet, whose marks sit in a group of their own. A mark the author or
 * `clipSetDomains` clipped to its plot stays so.
 */
export function holdPlotFrame<T extends {readonly marks?: unknown}>(spec: T): T {
  return {...spec, marks: holdMarks(spec.marks, VIEW_SIZE)};
}

/**
 * `marks` of a plot of `size`, or of no plot, as a facet's headers, with each view group's own held. A
 * plot's marks gain the margin and draw within it.
 */
function holdMarks(marks: unknown, size: PlotSize | undefined): unknown {
  if (!Array.isArray(marks)) {
    return marks;
  }
  const held = marks.map(mark => holdMark(mark, size));
  const hasDataMarks = marks.some(mark => checkIsRecord(mark) && mark.type !== 'group');
  if (size === undefined || !hasDataMarks) {
    return held;
  }
  return [computeMarginMark(size), ...held];
}

function holdMark(mark: unknown, size: PlotSize | undefined): unknown {
  if (!checkIsRecord(mark)) {
    return mark;
  }
  if (mark.type === 'group') {
    return {...mark, marks: holdMarks(mark.marks, readCellSize(mark))};
  }
  if (size === undefined || mark.clip !== undefined) {
    return mark;
  }
  return {...mark, clip: {path: {signal: computeMarginPath(size)}}};
}

/**
 * A view group's plot size, from the signals or values its
 * encoding sizes it by, or `undefined` for another group.
 */
function readCellSize(group: VegaMark): PlotSize | undefined {
  const style = group.style;
  const isCell = style === CELL_STYLE || (Array.isArray(style) && style.includes(CELL_STYLE));
  if (!isCell || !checkIsRecord(group.encode)) {
    return undefined;
  }
  const {update, enter} = group.encode;
  const encoding = checkIsRecord(update) ? update : enter;
  if (!checkIsRecord(encoding)) {
    return undefined;
  }
  const width = readSizeExpression(encoding.width);
  const height = readSizeExpression(encoding.height);
  return width === undefined || height === undefined ? undefined : {width, height};
}

function readSizeExpression(channel: unknown): string | undefined {
  if (!checkIsRecord(channel)) {
    return undefined;
  }
  if (typeof channel.signal === 'string') {
    return `(${channel.signal})`;
  }
  return typeof channel.value === 'number' ? String(channel.value) : undefined;
}

/**
 * An undrawn rectangle over the plot and its margin, which holds the view's bounds. Its role keeps it
 * from being read as data.
 */
function computeMarginMark(size: PlotSize): VegaMark {
  return {
    type: 'rect',
    name: 'typerion_plot_margin',
    role: 'plot-margin',
    interactive: false,
    aria: false,
    encode: {
      update: {
        x: {value: -PLOT_MARGIN_PX},
        y: {value: -PLOT_MARGIN_PX},
        x2: {signal: `${size.width} + ${PLOT_MARGIN_PX}`},
        y2: {signal: `${size.height} + ${PLOT_MARGIN_PX}`}
      }
    }
  };
}

/** The plot and its margin as a path, in the plot's own coordinates. */
function computeMarginPath(size: PlotSize): string {
  const near = -PLOT_MARGIN_PX;
  return `'M' + ${near} + ',' + ${near} + 'H' + (${size.width} + ${PLOT_MARGIN_PX}) + 'V' + (${size.height} + ${PLOT_MARGIN_PX}) + 'H' + ${near} + 'Z'`;
}

function checkIsRecord(value: unknown): value is VegaMark {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
