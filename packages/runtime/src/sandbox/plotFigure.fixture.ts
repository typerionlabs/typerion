/*
 * Figures shaped as Observable Plot draws them, with the scales it keeps on its figure, so a suite reads
 * a Plot figure without loading Plot.
 */

import type {PlotElement, PlotScale} from '#/sandbox/plotFigure.ts';

/*
 * Constants.
 */

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Plot's own default font, which a figure keeps until the page sets the chart font. */
const PLOT_FONT = 'system-ui, sans-serif';

const WIDTH = 640;

const HEIGHT = 400;

/**
 * How far off its exact place a real figure draws a mark, from float error in Plot's own arithmetic, so
 * a dot at zero sits a hair past its axis as it does in a browser.
 */
const DRAWN_ERROR_PX = 1e-6;

/** The plot inside Plot's default margins, in the SVG's units. */
const PLOT_BOX = {left: 40, top: 20, right: 620, bottom: 370} as const;

/*
 * Helpers.
 */

/**
 * A dot plot of `rows` along two linear scales, labelled `High` and `Rain`, with its dots in the text's
 * color, as Plot draws a lone series.
 */
export function createDotFigure(
  rows: readonly {readonly high: number; readonly rain: number}[]
): PlotElement {
  const x = createLinearScale([0, 10], [PLOT_BOX.left, PLOT_BOX.right], 'High');
  const y = createLinearScale([0, 10], [PLOT_BOX.bottom, PLOT_BOX.top], 'Rain');
  const svg = createPlotSvg();
  const dots = createGroup('dot');
  dots.setAttribute('fill', 'currentColor');
  for (const row of rows) {
    const circle = document.createElementNS(SVG_NAMESPACE, 'circle');
    circle.setAttribute('cx', String(x.apply(row.high)));
    circle.setAttribute('cy', String(y.apply(row.rain) + DRAWN_ERROR_PX));
    circle.setAttribute('r', '3');
    dots.append(circle);
  }
  svg.append(dots);
  return withScales(svg, {x, y});
}

/** A bar chart of kinds along a band scale, each bar titled with its kind and its days. */
export function createBarFigure(
  kinds: readonly {readonly kind: string; readonly days: number}[]
): PlotElement {
  const x = createBandScale(
    kinds.map(({kind}) => kind),
    [PLOT_BOX.left, PLOT_BOX.right]
  );
  const y = createLinearScale([0, 200], [PLOT_BOX.bottom, PLOT_BOX.top], undefined);
  const svg = createPlotSvg();
  const bars = createGroup('bar');
  for (const {kind, days} of kinds) {
    const rect = document.createElementNS(SVG_NAMESPACE, 'rect');
    rect.setAttribute('x', String(x.apply(kind)));
    rect.setAttribute('y', String(y.apply(days)));
    rect.setAttribute('width', String(x.bandwidth));
    rect.setAttribute('height', String(y.apply(0) - y.apply(days)));
    const title = document.createElementNS(SVG_NAMESPACE, 'title');
    title.textContent = `Kind: ${kind}\nDays: ${days}`;
    rect.append(title);
    bars.append(rect);
  }
  svg.append(bars);
  return withScales(svg, {x, y});
}

function createPlotSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('width', String(WIDTH));
  svg.setAttribute('height', String(HEIGHT));
  svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
  svg.setAttribute('font-family', PLOT_FONT);
  return svg;
}

function createGroup(kind: string): SVGGElement {
  const group = document.createElementNS(SVG_NAMESPACE, 'g');
  group.setAttribute('aria-label', kind);
  return group;
}

function withScales(svg: SVGSVGElement, scales: Readonly<Record<string, PlotScale>>): PlotElement {
  return Object.assign(svg, {scale: (name: string) => scales[name]});
}

function createLinearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
  label: string | undefined
): PlotScale {
  const toRange = (value: unknown): number =>
    range[0] + ((Number(value) - domain[0]) / (domain[1] - domain[0])) * (range[1] - range[0]);
  return {
    type: 'linear',
    domain,
    range,
    label,
    apply: toRange,
    invert: at => domain[0] + ((at - range[0]) / (range[1] - range[0])) * (domain[1] - domain[0])
  };
}

function createBandScale(
  domain: readonly string[],
  range: readonly [number, number]
): PlotScale & {readonly bandwidth: number} {
  const step = (range[1] - range[0]) / domain.length;
  const bandwidth = step * 0.9;
  return {
    type: 'band',
    domain,
    range,
    bandwidth,
    apply: value => range[0] + domain.indexOf(String(value)) * step
  };
}
