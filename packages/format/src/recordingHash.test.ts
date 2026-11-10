import {describe, expect, it} from 'vite-plus/test';

import {readNotebookFile} from '#/index.ts';
import {computeRecordedFrameCssHash, computeRecordedSourceHash} from '#/recordingHash.ts';
import type {Notebook} from '#/types/notebook.ts';

/*
 * Constants.
 */

const NOTEBOOK_SOURCE = [
  '---',
  'typerion: 1',
  'title: Recorded notebook',
  'summary: Recorded summary',
  'preview: script',
  'settings: {theme: dark, sizes: [2, 3]}',
  '---',
  '```ts {#script .wide read="code output" note=original}',
  'export const value = 1;',
  '```',
  '```html {for=script}',
  '<div>original</div>',
  '```',
  '```css {for=script}',
  'div { color: red; }',
  '```',
  '```csv {#rows key=id set=label types="id:number label:text"}',
  'id,label',
  '1,one',
  '```',
  '```sql {#query columns="id:number label:text?"}',
  'select * from rows',
  '```',
  '```r {#fit shares="answer:number"}',
  'answer <- 1',
  '```',
  '```toml {.lock}',
  'note = "original"',
  '[npm]',
  'direct = {version = "1.0.0", sha256 = "' + 'a'.repeat(64) + '"}',
  '[resolved.npm]',
  'transitive = "2.0.0"',
  '```',
  ''
].join('\n');

/*
 * Tests.
 */

describe('computeRecordedSourceHash', () => {
  it('returns deterministic lowercase SHA-256 with native Web Crypto', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const first = await computeRecordedSourceHash(notebook, new Map());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await computeRecordedSourceHash(readNotebook(NOTEBOOK_SOURCE), new Map())).toBe(first);
  });

  it.each([
    ['language', '```ts {#script', '```py {#script'],
    ['title', 'title: Recorded notebook', 'title: Changed notebook'],
    ['summary', 'summary: Recorded summary', 'summary: Changed summary'],
    ['preview', 'preview: script', 'preview: rows'],
    ['settings', 'theme: dark', 'theme: light'],
    ['source', 'export const value = 1;', 'export const value = 2;'],
    ['read presentation', 'read="code output"', 'read="output"'],
    ['classes', '.wide read=', '.narrow read='],
    ['attributes', 'note=original', 'note=changed'],
    ['shell HTML', '<div>original</div>', '<div>changed</div>'],
    ['shell CSS', 'color: red', 'color: blue'],
    ['data key', 'key=id', 'key=label'],
    ['data sets', 'set=label', 'set=id'],
    ['data types', 'types="id:number', 'types="id:text'],
    ['SQL column name', 'columns="id:number', 'columns="other:number'],
    ['SQL column type', 'columns="id:number', 'columns="id:text'],
    ['SQL column blankness', 'label:text?"', 'label:text"'],
    ['R shares', 'shares="answer:number"', 'shares="answer:string"'],
    ['direct package version', 'version = "1.0.0"', 'version = "1.1.0"'],
    ['package hash', 'a'.repeat(64), 'b'.repeat(64)],
    ['resolved package', 'transitive = "2.0.0"', 'transitive = "2.1.0"'],
    ['retained lock values', 'note = "original"', 'note = "changed"']
  ])('includes %s', async (_label, before, after) => {
    const original = readNotebook(NOTEBOOK_SOURCE);
    const changed = readNotebook(NOTEBOOK_SOURCE.replace(before, after));
    expect(await computeRecordedSourceHash(changed, new Map())).not.toBe(
      await computeRecordedSourceHash(original, new Map())
    );
  });

  it('includes references', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    expect(await computeRecordedSourceHash({...notebook, references: '@book{one}'}, new Map())).not.toBe(
      await computeRecordedSourceHash({...notebook, references: '@book{two}'}, new Map())
    );
  });

  it('preserves exact source code units after reading the notebook model', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    // The file reader normalizes line endings and refuses NULs. Draft model strings can contain both.
    const sources = ['a\nb', 'a\r\nb', 'a\rb', 'a\0b', 'a\\0b', '🧭', '\ud800', '\udc00', '\ufffd', ''];
    const hashes = await Promise.all(
      sources.map(source => computeRecordedSourceHash(withFirstCell(notebook, {source}), new Map()))
    );
    expect(new Set(hashes).size).toBe(sources.length);
  });

  it('does not normalize raw names or collide at embedded NUL boundaries', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const fields = [
      {name: 'left\0right', source: 'tail'},
      {name: 'left', source: 'right\0tail'},
      {name: 'é', source: 'tail'},
      {name: 'e\u0301', source: 'tail'},
      {name: 'left ', source: 'tail'},
      {name: 'left', source: 'tail'}
    ];
    const hashes = await Promise.all(
      fields.map(cell => computeRecordedSourceHash(withFirstCell(notebook, cell), new Map()))
    );
    expect(new Set(hashes).size).toBe(fields.length);
  });

  it('includes actual named transitive dependencies independently of Map insertion order', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const entries = [
      ['direct', 'import "transitive"'],
      ['transitive', 'export const n = 1;']
    ] as const;
    const original = await computeRecordedSourceHash(notebook, new Map(entries));
    expect(await computeRecordedSourceHash(notebook, new Map(entries.toReversed()))).toBe(original);
    for (const dependencies of [
      new Map([entries[0], ['transitive', 'export const n = 2;']]),
      new Map([entries[0], ['renamed', entries[1][1]]]),
      new Map([entries[0]]),
      new Map([...entries, ['extra', '']])
    ]) {
      expect(await computeRecordedSourceHash(notebook, dependencies)).not.toBe(original);
    }
    expect(await computeRecordedSourceHash(notebook, new Map([['a\0b', 'c']]))).not.toBe(
      await computeRecordedSourceHash(notebook, new Map([['a', 'b\0c']]))
    );
  });

  it('preserves cell and metadata array order', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const original = await computeRecordedSourceHash(notebook, new Map());
    expect(
      await computeRecordedSourceHash({...notebook, cells: notebook.cells.toReversed()}, new Map())
    ).not.toBe(original);
    expect(
      await computeRecordedSourceHash(withFirstCell(notebook, {read: ['output', 'code']}), new Map())
    ).not.toBe(original);
    const frontMatter = {settings: {theme: 'dark', sizes: [3, 2]}};
    expect(await computeRecordedSourceHash({...notebook, frontMatter}, new Map())).not.toBe(original);
  });

  it('ignores plain record key order throughout the notebook, not array order', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const frontMatter = {z: {b: true, a: [1, null]}, a: 'settings'};
    const first = {...notebook, frontMatter};
    const reordered = reverseProperties({
      ...notebook,
      frontMatter: {a: 'settings', z: {a: [1, null], b: true}},
      cells: notebook.cells.map(cell => reverseProperties(cell)),
      lock: {kept: notebook.lock.kept, resolved: notebook.lock.resolved, packages: notebook.lock.packages}
    });
    expect(await computeRecordedSourceHash(reordered, new Map())).toBe(
      await computeRecordedSourceHash(first, new Map())
    );
  });

  it('keeps scalar types and optional absence distinct without JSON coercions', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const values = [null, undefined, 'undefined', false, 'false', 0, -0, NaN, Infinity, -Infinity, 'NaN', {}];
    const hashes = await Promise.all(
      values.map(value => computeRecordedSourceHash({...notebook, frontMatter: {value}}, new Map()))
    );
    expect(new Set(hashes).size).toBe(values.length);
    expect(await computeRecordedSourceHash({...notebook, frontMatter: {}}, new Map())).not.toBe(hashes[1]);
  });

  it('supports repeated acyclic metadata without treating aliases as cycles', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const shared = {value: ['one', 'two']};
    const aliased = {...notebook, frontMatter: {a: shared, b: shared}};
    const copied = {
      ...notebook,
      frontMatter: {a: {value: ['one', 'two']}, b: {value: ['one', 'two']}}
    };
    expect(await computeRecordedSourceHash(aliased, new Map())).toBe(
      await computeRecordedSourceHash(copied, new Map())
    );
  });

  it.each([
    ['a Map', new Map([['key', 'value']])],
    ['a Set', new Set(['value'])],
    ['a bigint', 1n],
    ['a symbol', Symbol('value')],
    ['a function', () => 'value'],
    ['an invalid date', new Date(NaN)],
    ['a decorated date', Object.assign(new Date(0), {extra: 'value'})],
    ['an unsupported date subclass', new (class extends Date {})(0)],
    ['a sparse array', Array(1)],
    ['a decorated array', Object.assign(['value'], {extra: true})],
    ['an array subclass', new (class extends Array<string> {})('value')],
    ['a symbol key', {[Symbol('key')]: 'value'}],
    ['a hidden property', Object.defineProperty({}, 'key', {value: 'value'})],
    [
      'an accessor',
      Object.defineProperty({}, 'key', {
        enumerable: true,
        get() {
          throw new Error('Do not invoke getters.');
        }
      })
    ]
  ])('refuses %s rather than silently omitting it', async (_label, value) => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    await expect(computeRecordedSourceHash({...notebook, frontMatter: {value}}, new Map())).rejects.toThrow(
      /Recorded source/
    );
  });

  it('refuses cyclic metadata', async () => {
    const notebook = readNotebook(NOTEBOOK_SOURCE);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    await expect(computeRecordedSourceHash({...notebook, frontMatter: cyclic}, new Map())).rejects.toThrow(
      /cyclic/
    );
  });
});

describe('parsed TOML date identity', () => {
  it('distinguishes real reader date, time, local datetime, offset datetime and strings', async () => {
    const values = [
      '2026-11-01',
      '00:00:00',
      '2026-11-01T00:00:00',
      '2026-11-01T00:00:00Z',
      '2026-11-01T01:00:00+01:00',
      '2026-11-02T00:00:00Z',
      '2026-11-01T00:00:00.001Z',
      '"2026-11-01T00:00:00.000Z"'
    ];
    const hashes = await Promise.all(
      values.map(value => computeRecordedSourceHash(readWithDate(value), new Map()))
    );
    expect(new Set(hashes).size).toBe(values.length);
  });

  it('supports vanilla Date values without collapsing them into strings', async () => {
    const parsed = readWithDate('1970-01-01T00:00:00Z');
    const plain = {...parsed, lock: {...parsed.lock, kept: {when: new Date(0)}}};
    const changed = {...parsed, lock: {...parsed.lock, kept: {when: new Date(1)}}};
    const original = await computeRecordedSourceHash(plain, new Map());
    expect(await computeRecordedSourceHash(parsed, new Map())).toBe(original);
    expect(await computeRecordedSourceHash(changed, new Map())).not.toBe(original);
    expect(await computeRecordedSourceHash(readWithDate('"1970-01-01T00:00:00.000Z"'), new Map())).not.toBe(
      original
    );
  });

  it('starts at the parsed model when the reader discards sub-millisecond precision', async () => {
    const first = readWithDate('2026-11-01T00:00:00.1234Z');
    const second = readWithDate('2026-11-01T00:00:00.1235Z');
    expect((first.lock.kept.when as Date).toISOString()).toBe((second.lock.kept.when as Date).toISOString());
    expect(await computeRecordedSourceHash(first, new Map())).toBe(
      await computeRecordedSourceHash(second, new Map())
    );
  });
});

describe('computeRecordedFrameCssHash', () => {
  it('fingerprints exact CSS bytes without newline or Unicode normalization', async () => {
    const styles = ['', 'a\nb', 'a\r\nb', 'a\0b', 'a\\0b', 'é', 'e\u0301', '🧭', '\ud800', '\ufffd'];
    const hashes = await Promise.all(styles.map(computeRecordedFrameCssHash));
    expect(new Set(hashes).size).toBe(styles.length);
    for (const hash of hashes) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(await computeRecordedFrameCssHash(styles[1]!)).toBe(hashes[1]);
    expect(await computeRecordedFrameCssHash(NOTEBOOK_SOURCE)).not.toBe(
      await computeRecordedSourceHash(readNotebook(NOTEBOOK_SOURCE), new Map())
    );
  });
});

/*
 * Helpers.
 */

function readNotebook(source: string): Notebook {
  const read = readNotebookFile(source);
  if (read.notebook === undefined) {
    throw new Error(`Expected the hash fixture to read: ${read.problems[0].message}`);
  }
  return read.notebook;
}

function withFirstCell(
  notebook: Notebook,
  fields: {
    readonly name?: string;
    readonly source?: string;
    readonly read?: readonly ('code' | 'output')[];
  }
): Notebook {
  return {
    ...notebook,
    cells: notebook.cells.map((cell, index) => (index === 0 ? {...cell, ...fields} : cell))
  };
}

function readWithDate(value: string): Notebook {
  return readNotebook(`---\ntyperion: 1\n---\n\n\`\`\`toml {.lock}\nwhen = ${value}\n\`\`\`\n`);
}

function reverseProperties<T extends object>(value: T): T {
  const reordered = {...value};
  for (const key of Object.keys(reordered).toReversed()) {
    const descriptor = Object.getOwnPropertyDescriptor(reordered, key);
    if (descriptor === undefined) {
      throw new Error(`The copied object has no ${key} property.`);
    }
    Reflect.deleteProperty(reordered, key);
    Object.defineProperty(reordered, key, descriptor);
  }
  return reordered;
}
