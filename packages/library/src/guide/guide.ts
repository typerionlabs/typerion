/// <reference types="./markdownImports.d.ts" />

/*
 * The guide: how to write a Typerion notebook well, by topic, for an agent. Each topic is a Markdown
 * file beside this one, and its text is served byte for byte, so a host and the local app answer the
 * same words. A host builds its own index and tool descriptions from the list, never by editing a
 * topic.
 */

import cellsAndValues from '#/guide/cells-and-values.md?raw';
import format from '#/guide/format.md?raw';
import start from '#/guide/start.md?raw';

/*
 * Types.
 */

export type GuideTopic = {
  /**
   * The topic's permanent address, as `/guide/<id>.md`: a lowercase letter, then lowercase letters,
   * digits and dashes, so a host puts it in a path without encoding. A topic may be rewritten, never
   * renamed.
   */
  readonly id: string;
  /** The topic's heading, as its file's first line writes it. */
  readonly title: string;
  /** What the topic covers, in a line. */
  readonly summary: string;
  /** When an agent reads it: "Before …" or "When …", ending in a period. */
  readonly when: string;
};

/*
 * Constants.
 */

/** Every topic, in reading order, which a host lists them in. */
export const GUIDE_TOPICS: readonly GuideTopic[] = Object.freeze([
  {
    id: 'start',
    title: 'Start here',
    summary: 'What a notebook is, the file, and the loop from writing to checking.',
    when: 'Before anything else.'
  },
  {
    id: 'format',
    title: 'The notebook file',
    summary: 'The `.typerion.md` file: front matter, each kind of cell and its attributes, and the lock.',
    when: 'Before writing or editing a notebook file.'
  },
  {
    id: 'cells-and-values',
    title: 'Cells and values',
    summary: 'How cells share values, in and across TypeScript, Python, R, text and SQL.',
    when: 'When one cell uses a value another cell makes.'
  }
]);

const SOURCES: ReadonlyMap<string, string> = new Map([
  ['start', start],
  ['format', format],
  ['cells-and-values', cellsAndValues]
]);

/*
 * Helpers.
 */

/** The topic's Markdown, byte for byte as its file holds it, or `undefined` for an id the guide lacks. */
export function readGuideTopic(id: string): string | undefined {
  return SOURCES.get(id);
}
