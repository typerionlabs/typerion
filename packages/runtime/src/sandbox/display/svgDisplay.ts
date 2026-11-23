/*
 * An SVG figure in its display frame. A chart whose code read its marks, as an Observable Plot
 * figure's, shows each mark's details by pointer, tap and keyboard, and takes a pick along its axes or
 * of its marks, as a Vega chart does.
 */

import {attachHover, computeHoverName, sortMarks} from '#/sandbox/display/chartHover.ts';
import type {ChartHover, HoverMark} from '#/sandbox/display/chartHover.ts';
import {computeAxesName} from '#/sandbox/display/chartName.ts';
import type {ChartPicking} from '#/sandbox/display/chartPicking.ts';
import {attachPointPicking} from '#/sandbox/display/pointPicking.ts';
import {parseSvgMarkup} from '#/sandbox/display/svgMarkup.ts';
import {attachSvgPicking} from '#/sandbox/display/svgPicking.ts';
import type {FigurePicking} from '#/sandbox/display/vegaDisplay.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import type {ChartMark, FigureValue} from '#/schemas/displays.ts';

/*
 * Helpers.
 */

/**
 * Shows an SVG figure, named for a screen reader by the axes' titles its language wrote on it when its
 * author named nothing. Returns the release of its hover and picking when either is available.
 * @sideEffect Replaces `root`'s content, and adds the chart's hover and picking to the frame.
 */
export function showSvg(
  root: HTMLElement,
  display: Extract<FigureValue, {readonly kind: 'svg'}>,
  picking?: FigurePicking
): (() => void) | undefined {
  root.replaceChildren(parseSvgMarkup(display.markup, root.ownerDocument));
  const name = nameSvg(root.querySelector('svg'), display.marks !== undefined ? 'Chart' : 'SVG figure');
  if (display.marksError !== undefined) {
    root.append(createMarksNote(root.ownerDocument, display.marksError));
  }
  const marks = display.marks ?? [];
  const readMarks = (): readonly HoverMark[] => sortMarks(placeSvgMarks(root, marks));
  const hover = marks.length === 0 ? undefined : attachHover(root, readMarks, 'nearest', name);
  if (picking === undefined) {
    return hover?.dispose;
  }
  try {
    const controller = attachSvgPick(root, display, picking, readMarks, hover);
    return controller === undefined ? hover?.dispose : showPick(controller, picking, hover);
  } catch (error) {
    hover?.dispose();
    throw error;
  }
}

/**
 * Draws the pick the page holds and each it sends after, and returns the release of the picking and
 * the hover under it.
 * @sideEffect Draws the pick on the chart.
 */
function showPick(
  controller: ChartPicking,
  picking: FigurePicking,
  hover: ChartHover | undefined
): () => void {
  try {
    controller.show(picking.readPick());
    picking.onReady(parts => controller.show(parts));
  } catch (error) {
    controller.dispose();
    throw error;
  }
  return () => {
    try {
      controller.dispose();
    } finally {
      hover?.dispose();
    }
  };
}

/** A note under the chart, for sighted and screen-reader readers alike, of why its marks show no details. */
function createMarksNote(document: Document, reason: string): HTMLElement {
  const note = document.createElement('p');
  note.setAttribute('data-marks-error', '');
  note.textContent = reason;
  return note;
}

/**
 * The SVG's name for a screen reader, by the axes' titles its language wrote on it when its author
 * named nothing.
 * @sideEffect Sets the SVG's `aria-label` when it has none.
 */
function nameSvg(svg: SVGSVGElement | null, fallback: string): string {
  const referenced = svg
    ?.getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .map(id => svg.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
  const authored =
    referenced ??
    svg?.getAttribute('aria-label') ??
    svg?.querySelector('desc')?.textContent.trim() ??
    svg?.querySelector('title')?.textContent.trim();
  const hasAxes = svg?.dataset.axisX !== undefined || svg?.dataset.axisY !== undefined;
  const axes = hasAxes ? computeAxesName(svg?.dataset.axisX, svg?.dataset.axisY) : fallback;
  const name = authored === undefined || authored === '' ? axes : authored;
  svg?.setAttribute('aria-label', name);
  if (!svg?.hasAttribute('role')) {
    svg?.setAttribute('role', 'img');
  }
  return name;
}

/**
 * The picking a chart's binding asks for: of several marks, each known by its place in `marks`, or
 * along the axes its pick map maps.
 * @sideEffect Adds the picking's layer, stylesheet and listeners to the frame.
 * @throws For an axis pick that arrived without its map.
 */
function attachSvgPick(
  root: HTMLElement,
  display: Extract<FigureValue, {readonly kind: 'svg'}>,
  picking: FigurePicking,
  readMarks: () => readonly HoverMark[],
  hover: ChartHover | undefined
): ChartPicking | undefined {
  const report = (parts: readonly ChartPickPart[]): void => picking.onPick(parts);
  const isSinglePoint = picking.binding.channels.includes('point');
  if (isSinglePoint || picking.binding.channels.includes('points')) {
    if (hover === undefined) {
      return undefined;
    }
    return attachPointPicking(
      root,
      readMarks,
      hover,
      report,
      isSinglePoint ? 'one' : 'many',
      picking.binding.axes
    );
  }
  if (display.pickMap === undefined) {
    throw new Error('An SVG chart picks along its axes only with a map of where they lie.');
  }
  return attachSvgPicking(root, display.pickMap, picking.binding, report, () => hover?.readStepped());
}

/**
 * Each mark on screen, from its place in the SVG's own units, through the SVG's scaling as the page
 * lays it out. Mark `i` is point `i`, the row "Show data" lists `i`th.
 */
function placeSvgMarks(root: HTMLElement, marks: readonly ChartMark[]): readonly HoverMark[] {
  const matrix = root.querySelector('svg')?.getScreenCTM() ?? undefined;
  return marks.map((mark, index) => {
    const at = placeSvgPoint(matrix, mark.x, mark.y);
    const point = {series: 0, index};
    // A field's name reads as every chart's hover names it: `pop_est` as "Pop est".
    const lines = mark.lines.map(line => nameHoverLine(line));
    if (mark.box === undefined) {
      return {x: at.x, y: at.y, lines, point};
    }
    const [left, top, right, bottom] = mark.box;
    const corner = placeSvgPoint(matrix, left, top);
    const opposite = placeSvgPoint(matrix, right, bottom);
    const box = {
      left: Math.min(corner.x, opposite.x),
      top: Math.min(corner.y, opposite.y),
      right: Math.max(corner.x, opposite.x),
      bottom: Math.max(corner.y, opposite.y)
    };
    return {x: at.x, y: at.y, lines, box, point};
  });
}

function placeSvgPoint(matrix: DOMMatrix | undefined, x: number, y: number): DOMPoint {
  if (matrix === undefined) {
    return new DOMPoint(x, y);
  }
  return new DOMPoint(x, y).matrixTransform(matrix);
}

/** A hover line, `name: value`, with its name as hover details say it, or the line as it is without one. */
function nameHoverLine(line: string): string {
  const at = line.indexOf(': ');
  if (at === -1) {
    return line;
  }
  return `${computeHoverName(line.slice(0, at))}${line.slice(at)}`;
}
