import * as v from 'valibot';
import {isMap, isScalar, LineCounter, parseDocument} from 'yaml';
import type {Document} from 'yaml';

import {NotebookFileError, RESERVED_KEYS} from '#/problems.ts';
import {INVISIBLE_TEXT} from '#/schemas/notebook.ts';

/*
 * Types.
 */

export type FrontMatter = {
  readonly title: string;
  readonly summary: string;
  readonly preview: string | undefined;
  /** The file line of `preview`, for the error when it names no cell. */
  readonly previewLine: number;
  readonly kept: Readonly<Record<string, unknown>>;
  readonly body: string;
  readonly bodyOffset: number;
};

/*
 * Constants.
 */

/** The version this code writes, and the newest it reads. */
export const FORMAT_VERSION = 1;

const FRONT_MATTER_PATTERN = /^---\n([\s\S]*?)\n---\n/;

/** The front matter's YAML starts on the file's second line, after the opening `---`. */
const YAML_FIRST_LINE = 2;

/*
 * Schemas.
 */

/** `title:` or `summary:` with nothing after it is YAML's null, which reads as none. */
const frontMatterSchema = v.looseObject({
  typerion: v.unknown(),
  title: v.nullish(v.string('`title` is text, in quotes where it could read as something else.'), ''),
  summary: v.nullish(v.string('`summary` is text, in quotes where it could read as something else.'), ''),
  preview: v.optional(v.string('`preview` names a cell, so it is a cell name in quotes.'))
});

const versionSchema = v.literal(FORMAT_VERSION);

const newerVersionSchema = v.pipe(v.number(), v.gtValue(FORMAT_VERSION));

/*
 * Helpers.
 */

/** `text` has LF line breaks only. */
export function readFrontMatter(text: string): FrontMatter {
  const match = FRONT_MATTER_PATTERN.exec(text);
  if (match === null) {
    throw new NotebookFileError(
      'missing-front-matter',
      1,
      'A notebook file starts with front matter: a line of three dashes, then `typerion: 1`.'
    );
  }
  const {value, keyLines} = parseYaml(match[1] ?? '');
  const lineOf = (key: string) => keyLines.get(key) ?? YAML_FIRST_LINE;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new NotebookFileError(
      'front-matter-not-mapping',
      YAML_FIRST_LINE,
      'The front matter is not a list of `key: value` lines.'
    );
  }
  checkVersion('typerion' in value ? value.typerion : undefined, lineOf('typerion'));
  // Refused rather than kept, so no consumer of the kept keys can reach an object's prototype through them.
  const reserved = Object.getOwnPropertyNames(value).find(key => RESERVED_KEYS.has(key));
  if (reserved !== undefined) {
    throw new NotebookFileError(
      'reserved-front-matter-key',
      lineOf(reserved),
      `\`${reserved}\` can't be a front matter key: name it something else.`
    );
  }
  const read = v.safeParse(frontMatterSchema, value);
  if (!read.success) {
    const [issue] = read.issues;
    throw new NotebookFileError(
      'invalid-front-matter-field',
      lineOf(String(issue.path?.[0]?.key)),
      issue.message
    );
  }
  const {typerion: _version, title, summary, preview, ...kept} = read.output;
  return {
    // A title a reader couldn't see, such as zero-width spaces alone, is no title.
    title: INVISIBLE_TEXT.test(title) ? '' : title,
    summary,
    preview,
    previewLine: lineOf('preview'),
    kept,
    body: text.slice(match[0].length),
    bodyOffset: match[0].split('\n').length - 1
  };
}

function parseYaml(yaml: string): {readonly value: unknown; readonly keyLines: ReadonlyMap<string, number>} {
  const lineCounter = new LineCounter();
  const document = parseDocument(yaml, {lineCounter, prettyErrors: false});
  const [error] = document.errors;
  if (error !== undefined) {
    throw new NotebookFileError(
      'front-matter-not-yaml',
      YAML_FIRST_LINE - 1 + lineCounter.linePos(error.pos[0]).line,
      `The front matter is not valid YAML: ${endSentence(error.message)}`
    );
  }
  const keyLines = new Map(
    (isMap(document.contents) ? document.contents.items : []).flatMap(pair => {
      if (!isScalar(pair.key) || pair.key.range === undefined || pair.key.range === null) {
        return [];
      }
      const keyLine = YAML_FIRST_LINE - 1 + lineCounter.linePos(pair.key.range[0]).line;
      return [[String(pair.key.value), keyLine] as const];
    })
  );
  return {value: convertYaml(document), keyLines};
}

/** An alias that expands too far, such as a billion laughs, has no line. */
function convertYaml(document: Document.Parsed): unknown {
  try {
    return document.toJS();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new NotebookFileError(
      'front-matter-not-yaml',
      YAML_FIRST_LINE,
      `The front matter is not valid YAML: ${endSentence(reason)}`
    );
  }
}

function checkVersion(version: unknown, line: number): void {
  if (v.is(versionSchema, version)) {
    return;
  }
  if (v.is(newerVersionSchema, version)) {
    throw new NotebookFileError(
      'newer-version',
      line,
      `This notebook was made by a newer Typerion (format ${version}). This one reads format ${FORMAT_VERSION}.`
    );
  }
  throw new NotebookFileError(
    'missing-version',
    line,
    'The front matter needs `typerion: 1`, the version of the format.'
  );
}

/** A library's message as a sentence, with one final period whether or not it had one. */
function endSentence(message: string): string {
  return `${message.replace(/\.$/, '')}.`;
}
