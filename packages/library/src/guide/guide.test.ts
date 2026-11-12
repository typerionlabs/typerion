import {readdirSync, readFileSync} from 'node:fs';

import {FORMAT_SPEC} from '@typerionlabs/format/spec';
import {describe, expect, it} from 'vite-plus/test';

import {GUIDE_TOPICS, readGuideTopic} from '#/guide/guide.ts';

/*
 * Constants.
 */

const GUIDE_DIR = new URL('./', import.meta.url);

/**
 * Every id a host has served at `/guide/<id>.md`. An id is a public address once it lands, so this list
 * only grows.
 */
const LANDED_IDS = [
  'start',
  'connect',
  'format',
  'cells-and-values',
  'typescript',
  'python',
  'r',
  'charts',
  'inputs',
  'text',
  'packages',
  'files-and-data',
  'checking-and-publishing',
  'converting'
];

const TOPIC_ID = /^[a-z][a-z0-9-]*$/;

/** A topic named as a cross-reference, as "See `charts`" or "The `format` topic". */
const TOPIC_REFERENCE = /See `([a-z][a-z0-9-]*)`|The `([a-z][a-z0-9-]*)` topic/g;

/** A placeholder or include a server would fill in, which a topic served as written can't hold. */
const TEMPLATE_MARK = /\{\{[a-zA-Z]+\}\}|<!-- (?:example|python-types|checker-fallback)\b/;

/** What a module imports or re-exports from, whatever the formatter's line breaks. */
const MODULE_SOURCE = /(?:from|import)\s+'([^']+)'/g;

/** The facts the `format` topic states that the specification states too. */
const SHARED_FORMAT_FACTS = [
  'typerion: 1',
  'read="code output"',
  'read=""',
  'key=',
  'set=',
  'types=',
  '`number`, `text`, `boolean`',
  'columns=',
  'shares=',
  "#' @export",
  'for=',
  '{.references}',
  '{.lock}',
  '[imports]',
  '[npm]',
  '[pypi]',
  '[cran]',
  '[resolved.',
  '[data]'
];

/*
 * Tests.
 */

describe('GUIDE_TOPICS', () => {
  it('lists exactly the topic files beside it, each id once', () => {
    const files = readdirSync(GUIDE_DIR).filter(file => file.endsWith('.md'));
    const ids = GUIDE_TOPICS.map(topic => topic.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.map(id => `${id}.md`).toSorted()).toEqual(files.toSorted());
  });

  it('keeps every landed id, each a path segment that needs no encoding', () => {
    const ids = GUIDE_TOPICS.map(topic => topic.id);

    expect(ids).toEqual(expect.arrayContaining(LANDED_IDS));
    for (const id of ids) {
      expect(id).toMatch(TOPIC_ID);
    }
  });

  it("titles each topic as its file's heading", () => {
    for (const topic of GUIDE_TOPICS) {
      expect(readGuideTopic(topic.id)?.split('\n', 1)[0]).toBe(`# ${topic.title}`);
    }
  });
});

describe('the topics', () => {
  it('name only topics the guide has', () => {
    const ids = new Set(GUIDE_TOPICS.map(topic => topic.id));
    for (const topic of GUIDE_TOPICS) {
      const references = [...readTopic(topic.id).matchAll(TOPIC_REFERENCE)].map(
        match => match[1] ?? match[2] ?? ''
      );
      expect(references.filter(reference => !ids.has(reference))).toEqual([]);
    }
  });

  it('hold no template mark, since they are served as written', () => {
    for (const topic of GUIDE_TOPICS) {
      expect(readTopic(topic.id)).not.toMatch(TEMPLATE_MARK);
    }
  });

  it('agree with the specification on the facts both state', () => {
    const format = readTopic('format');
    for (const fact of SHARED_FORMAT_FACTS) {
      expect(format).toContain(fact);
      expect(FORMAT_SPEC).toContain(fact);
    }
  });
});

describe('readGuideTopic', () => {
  it('answers undefined for an id the guide lacks, an inherited key included', () => {
    expect(readGuideTopic('nowhere')).toBeUndefined();
    expect(readGuideTopic('constructor')).toBeUndefined();
  });
});

describe('the guide module', () => {
  it('imports only its topic files, so a host that reads it loads nothing else', () => {
    const source = readFileSync(new URL('./guide.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(MODULE_SOURCE)].map(match => match[1]);

    expect(imports.toSorted()).toEqual(GUIDE_TOPICS.map(topic => `#/guide/${topic.id}.md?raw`).toSorted());
  });
});

/*
 * Helpers.
 */

function readTopic(id: string): string {
  const source = readGuideTopic(id);
  if (source === undefined) {
    throw new Error(`The guide has no topic "${id}".`);
  }
  return source;
}
