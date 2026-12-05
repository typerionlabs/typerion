/// <reference types="./markdownImports.d.ts" />

/*
 * The guide: how to write a Typerion notebook well, by topic, for an agent. Each topic is a Markdown
 * file beside this one, and its text is served byte for byte, so a host and the local app answer the
 * same words. A host builds its own index and tool descriptions from the list, never by editing a
 * topic.
 */

import cellsAndValues from '#/guide/cells-and-values.md?raw';
import charts from '#/guide/charts.md?raw';
import checkingAndPublishing from '#/guide/checking-and-publishing.md?raw';
import connect from '#/guide/connect.md?raw';
import converting from '#/guide/converting.md?raw';
import filesAndData from '#/guide/files-and-data.md?raw';
import format from '#/guide/format.md?raw';
import inputs from '#/guide/inputs.md?raw';
import lua from '#/guide/lua.md?raw';
import packages from '#/guide/packages.md?raw';
import python from '#/guide/python.md?raw';
import r from '#/guide/r.md?raw';
import start from '#/guide/start.md?raw';
import text from '#/guide/text.md?raw';
import typescript from '#/guide/typescript.md?raw';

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

/** A topic with its Markdown, which adds a topic to a guide or takes the place of one with its id. */
export type GuideTopicSource = GuideTopic & {readonly source: string};

/** A guide's topics in reading order, with each one's Markdown by id. */
export type Guide = {
  readonly topics: readonly GuideTopic[];
  /** The topic's Markdown, or `undefined` for an id the guide lacks. */
  readonly readTopic: (id: string) => string | undefined;
};

/*
 * Constants.
 */

const TOPIC_ID = /^[a-z][a-z0-9-]*$/;

/** Every topic, in reading order, which a host lists them in. */
export const GUIDE_TOPICS: readonly GuideTopic[] = Object.freeze([
  {
    id: 'start',
    title: 'Start here',
    summary: 'What a notebook is, the file, and the loop from writing to checking.',
    when: 'Before anything else.'
  },
  {
    id: 'connect',
    title: 'Working without a host',
    summary: 'Checking, running and opening a notebook file on your machine, with no account or server.',
    when: "When there's no host to connect to, or before you hand over a file."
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
    summary: 'How cells run and share values, in and across TypeScript, Python, R, Lua, text and SQL.',
    when: 'When running cells, editing code or using a value another cell makes.'
  },
  {
    id: 'typescript',
    title: 'TypeScript',
    summary: 'Every typerion: module a TypeScript cell imports, with examples.',
    when: 'When writing a TypeScript cell.'
  },
  {
    id: 'python',
    title: 'Python',
    summary: "Python's typerion modules, controls, Matplotlib, Altair and Plotly charts, and tables.",
    when: 'When writing a Python cell.'
  },
  {
    id: 'r',
    title: 'R',
    summary: "R's typerion controls, charts, SVG figures, tables and models, and what each control gives.",
    when: 'When writing an R cell.'
  },
  {
    id: 'lua',
    title: 'Lua',
    summary: "Lua's modules, imports, controls, Vega-Lite charts and tables.",
    when: 'When writing a Lua cell.'
  },
  {
    id: 'charts',
    title: 'Charts',
    summary: 'The chart library each language draws with, picks as inputs, and zoom.',
    when: 'When drawing a chart, or letting a reader pick from one.'
  },
  {
    id: 'inputs',
    title: 'Inputs',
    summary: 'Every control, in TypeScript, Python, R and Lua, and picks from tables and charts.',
    when: 'When adding a slider, a menu or any other control.'
  },
  {
    id: 'text',
    title: 'Text and diagrams',
    summary: 'Text cells: Markdown, live values, formulas, sources, notes and diagrams.',
    when: 'When writing prose, formulas, citations or diagrams.'
  },
  {
    id: 'packages',
    title: 'Packages',
    summary: "npm, PyPI, CRAN and LuaRocks packages, how they're pinned, and what can run in a browser.",
    when: 'When a cell imports a package from npm, PyPI, CRAN or LuaRocks.'
  },
  {
    id: 'files-and-data',
    title: 'Files and data',
    summary: "Data cells, SQL cells, a reader's own files, and bigger data.",
    when: 'When a notebook holds a table of data, runs SQL, or reads a file.'
  },
  {
    id: 'checking-and-publishing',
    title: 'Checking and publishing',
    summary: 'Checking a file on your machine, opening it in the editor, and where publishing lives.',
    when: 'Before checking or publishing a notebook, or handing it over.'
  },
  {
    id: 'converting',
    title: 'Converting a notebook',
    summary: "Converting a Jupyter or marimo notebook: what changes, data, what can't move, and the loop.",
    when: 'When converting a Jupyter or marimo notebook.'
  }
]);

const SOURCES: ReadonlyMap<string, string> = new Map([
  ['start', start],
  ['connect', connect],
  ['format', format],
  ['cells-and-values', cellsAndValues],
  ['typescript', typescript],
  ['python', python],
  ['r', r],
  ['lua', lua],
  ['charts', charts],
  ['inputs', inputs],
  ['text', text],
  ['packages', packages],
  ['files-and-data', filesAndData],
  ['checking-and-publishing', checkingAndPublishing],
  ['converting', converting]
]);

/*
 * Helpers.
 */

/**
 * The guide with `topics` composed in: one whose id the guide has takes that topic's place in reading
 * order, and a new one follows the rest, in the order given. Throws for a malformed id, an id given twice,
 * or a source whose first line isn't `# <title>`.
 */
export function composeGuide(topics: readonly GuideTopicSource[] = []): Guide {
  const given = new Map<string, GuideTopicSource>();
  for (const topic of topics) {
    checkTopicSource(topic, given);
    given.set(topic.id, topic);
  }
  const composed = [
    ...GUIDE_TOPICS.map(topic => given.get(topic.id) ?? topic),
    ...[...given.values()].filter(topic => !SOURCES.has(topic.id))
  ];
  const sources = new Map([...SOURCES, ...[...given].map(([id, topic]) => [id, topic.source] as const)]);
  return {
    topics: Object.freeze(composed.map(({id, title, summary, when}) => ({id, title, summary, when}))),
    readTopic: id => sources.get(id)
  };
}

/** The topic's Markdown, byte for byte as its file holds it, or `undefined` for an id the guide lacks. */
export function readGuideTopic(id: string): string | undefined {
  return SOURCES.get(id);
}

function checkTopicSource(topic: GuideTopicSource, given: ReadonlyMap<string, GuideTopicSource>): void {
  if (!TOPIC_ID.test(topic.id)) {
    throw new Error(
      `A guide topic's id is a lowercase letter, then letters, digits and dashes, not "${topic.id}".`
    );
  }
  if (given.has(topic.id)) {
    throw new Error(`The guide topic "${topic.id}" is given twice.`);
  }
  if (topic.source.split('\n', 1)[0] !== `# ${topic.title}`) {
    throw new Error(`The guide topic "${topic.id}" must start with its heading, "# ${topic.title}".`);
  }
}
