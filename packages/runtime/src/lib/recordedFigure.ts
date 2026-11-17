/*
 * A recorded figure's file: the figure as JSON text, named by its SHA-256. A record's reader checks the
 * file against its name and the figure schema before it draws anything from it.
 */

import {computeTextSha256} from '@typerionlabs/format/hash';
import * as v from 'valibot';

import {recordedFigureValueSchema} from '#/schemas/displays.ts';
import type {RecordedFigureValue} from '#/schemas/displays.ts';
import {
  FIGURE_CAPS,
  MAX_CHART_MARKS,
  MAX_MARK_LINES,
  MAX_MARKS_TEXT_LENGTH,
  MAX_TEXT_LENGTH
} from '#/schemas/limits.ts';

/*
 * Constants.
 */

// A UTF-16 code unit needs at most six JSON characters, including a lone surrogate's escape.
const MAX_JSON_ESCAPE_LENGTH = 6;

/** The longest a finite number's JSON is. */
const LONGEST_NUMBER = -2.2250738585072014e-308;

/** The longest JSON one mark takes, past its lines' text, and the comma after it. */
const MAX_MARK_FRAME_LENGTH =
  JSON.stringify({
    x: LONGEST_NUMBER,
    y: LONGEST_NUMBER,
    lines: Array.from({length: MAX_MARK_LINES}, () => ''),
    box: [LONGEST_NUMBER, LONGEST_NUMBER, LONGEST_NUMBER, LONGEST_NUMBER]
  }).length + 1;

const MAX_MARKS_LENGTH =
  JSON.stringify({marks: []}).length +
  MAX_CHART_MARKS * MAX_MARK_FRAME_LENGTH +
  MAX_MARKS_TEXT_LENGTH * MAX_JSON_ESCAPE_LENGTH;

// Version, alt text, ink, grid and the data error can each hold bounded text.
const MAX_PLOTLY_TEXT_FIELDS = 5;

const MAX_PLOTLY_DRAWING_LENGTH =
  (FIGURE_CAPS.plotly.length + MAX_PLOTLY_TEXT_FIELDS * MAX_TEXT_LENGTH) * MAX_JSON_ESCAPE_LENGTH +
  JSON.stringify({
    kind: 'plotly',
    figureJson: '',
    plotlyVersion: '',
    alt: '',
    inkColors: {ink: '', grid: ''},
    dataError: ''
  }).length;

/** Bounds the whole recorded figure asset, including its data, before hashing or parsing it. */
export const MAX_FIGURE_ASSET_LENGTH = Math.max(
  FIGURE_CAPS.svg.length * MAX_JSON_ESCAPE_LENGTH +
    JSON.stringify({kind: 'svg', markup: ''}).length +
    MAX_MARKS_LENGTH,
  FIGURE_CAPS['vega-lite'].length * MAX_JSON_ESCAPE_LENGTH +
    JSON.stringify({kind: 'vega-lite', specJson: ''}).length,
  MAX_PLOTLY_DRAWING_LENGTH
);

/*
 * Helpers.
 */

/**
 * The figure a record's figure file holds, once its text is `hash`'s and the figure schema admits it.
 * @throws When the text is too long, isn't the file `hash` names, or isn't a recorded figure.
 */
export async function readRecordedFigure(hash: string, json: unknown): Promise<RecordedFigureValue> {
  if (typeof json !== 'string' || json.length > MAX_FIGURE_ASSET_LENGTH) {
    throw new Error(`Recorded figure asset ${hash} exceeds the figure JSON length limit.`);
  }
  if ((await computeTextSha256(json)) !== hash) {
    throw new Error(`Recorded figure asset ${hash} has a SHA-256 mismatch.`);
  }
  const parsed = v.safeParse(recordedFigureValueSchema, parseFigureJson(json, hash), {abortEarly: true});
  if (!parsed.success) {
    throw new Error(`Invalid recorded figure asset ${hash}: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

function parseFigureJson(json: string, hash: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(`Invalid JSON in recorded figure asset ${hash}.`);
  }
}
