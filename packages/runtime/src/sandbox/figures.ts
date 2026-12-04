/*
 * A cell's figure as the display value `chart` or `svg` hands the host. Each helper checks its argument
 * and throws on one it can't show, so a mistake fails at the call rather than leaving the cell blank.
 */

import {isCalendarDate, isClockTime} from '@typerionlabs/format/temporal';

import type {DisplayValue, FigureValue} from '#/schemas/displays.ts';
import {FIGURE_CAPS, KIBIBYTE, MEBIBYTE} from '#/schemas/limits.ts';

/*
 * Constants.
 */

/** An SVG document starts with its root element, after any XML prolog or comment. */
const SVG_START_PATTERN = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg\b/;

const VEGA_LITE_SCHEMA_PATTERN = /vega-lite/;
export const VEGA_LITE_SCHEMA = 'https://vega.github.io/schema/vega-lite/v6.json';
const VEGA_LITE_DRAWINGS = ['mark', 'layer', 'concat', 'hconcat', 'vconcat', 'facet', 'repeat', 'spec'];
const MIDNIGHT_UTC = 'T00:00:00.000Z';

/*
 * Helpers.
 */

/**
 * A Vega-Lite figure using the pinned schema when its plain spec leaves the version implicit.
 * @throws When `spec` isn't a Vega-Lite spec of plain data.
 */
export function computeChartDisplay(spec: unknown): Extract<FigureValue, {readonly kind: 'vega-lite'}> {
  const specJson = toJson(normalizeChartSpec(spec));
  if (specJson === undefined) {
    throw new TypeError('chart takes a spec of plain data. This one holds something JSON cannot carry.');
  }
  return {kind: 'vega-lite', specJson};
}

/** @throws When `spec` is neither schema-tagged nor a plain Vega-Lite shape. */
export function normalizeChartSpec(spec: unknown): Readonly<Record<string, unknown>> {
  const schema = readChartSchema(spec);
  if (schema === undefined && checkIsImplicitSpec(spec)) {
    return {...spec, $schema: VEGA_LITE_SCHEMA};
  }
  if (typeof schema !== 'string' || !VEGA_LITE_SCHEMA_PATTERN.test(schema)) {
    throw new TypeError('chart takes a Vega-Lite spec, with its $schema.');
  }
  return spec as Readonly<Record<string, unknown>>;
}

export function readChartSchema(spec: unknown): unknown {
  return typeof spec === 'object' && spec !== null && '$schema' in spec ? spec.$schema : undefined;
}

/** @throws When `markup` isn't an SVG document. */
export function computeSvgDisplay(markup: unknown): Extract<FigureValue, {readonly kind: 'svg'}> {
  if (typeof markup !== 'string' || !SVG_START_PATTERN.test(markup)) {
    throw new TypeError('svg takes the markup of an SVG document, starting with <svg>.');
  }
  return {kind: 'svg', markup};
}

/**
 * What a cell says of a figure too large to draw, naming its size and its kind's cap, or `undefined` for
 * one within it, or none.
 */
export function describeOversizedFigure(display: DisplayValue | undefined): string | undefined {
  if (display === undefined || display.kind === 'table') {
    return undefined;
  }
  const cap = FIGURE_CAPS[display.kind];
  const length = readDrawing(display).length;
  if (length <= cap.length) {
    return undefined;
  }
  return `This figure is ${formatSize(length)}, past the ${formatSize(cap.length)} ${cap.name} figure can be. Plot fewer points, keep only the columns you chart, or summarize them.`;
}

/** A size as a reader reads it: `512 KB`, `4.7 MB`. */
function formatSize(bytes: number): string {
  if (bytes < MEBIBYTE) {
    return `${Math.round(bytes / KIBIBYTE)} KB`;
  }
  const megabytes = bytes / MEBIBYTE;
  return Number.isInteger(megabytes) ? `${megabytes} MB` : `${megabytes.toFixed(1)} MB`;
}

function readDrawing(display: FigureValue): string {
  if (display.kind === 'svg') {
    return display.markup;
  }
  if (display.kind === 'plotly') {
    return display.figureJson;
  }
  return display.specJson;
}

function checkIsImplicitSpec(spec: unknown): spec is Record<string, unknown> {
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(spec);
  return (
    (prototype === Object.prototype || prototype === null) &&
    VEGA_LITE_DRAWINGS.some(key => Object.hasOwn(spec, key)) &&
    (Object.hasOwn(spec, 'data') || Object.hasOwn(spec, 'encoding'))
  );
}

/** The object's JSON, or `undefined` for one JSON can't carry, or that isn't an object once it has. */
function toJson(value: object): string | undefined {
  try {
    const json = JSON.stringify(value, function (key, member: unknown) {
      if (typeof member === 'string' && member.endsWith(MIDNIGHT_UTC)) {
        const original: unknown = Object.getOwnPropertyDescriptor(this, key)?.value;
        if (isCalendarDate(original)) {
          return member.slice(0, -MIDNIGHT_UTC.length);
        }
      }
      return isClockTime(member) ? member.__typerionTime : member;
    });
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? json : undefined;
  } catch {
    return undefined;
  }
}
