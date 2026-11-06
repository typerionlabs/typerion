import {existsSync, readdirSync, readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {readNotebookFile, writeNotebookFile} from '#/index.ts';
import type {Cell, LockTables, Notebook, NotebookWarning} from '#/index.ts';

/*
 * Constants.
 */

const CONFORMANCE = new URL('../conformance/', import.meta.url);

const FILE_SUFFIX = '.typerion.md';

const CASES = readdirSync(CONFORMANCE)
  .filter(name => name.endsWith(FILE_SUFFIX))
  .map(name => name.slice(0, -FILE_SUFFIX.length));

/** Cases from Typerion's library, written by its writer, which must write them back byte for byte. */
const LIBRARY_PREFIX = 'library-';

/**
 * The bytes each byte-exact case is about. A tool that rewrites line endings or strips a byte-order mark
 * would leave its case passing for the wrong reason.
 */
const KEPT_BYTES: Readonly<Record<string, RegExp>> = {
  'crlf-line-endings': /\r\n/,
  'lone-cr-line-endings': /\r(?!\n)/,
  'byte-order-mark': /^﻿/,
  'error-nul-byte': /\0/
};

/*
 * Tests.
 */

describe('conformance', () => {
  it.each(CASES)('%s', caseName => {
    const text = readFileSync(new URL(`${caseName}${FILE_SUFFIX}`, CONFORMANCE), 'utf8');
    const keptBytes = KEPT_BYTES[caseName];
    if (keptBytes !== undefined) {
      expect(text).toMatch(keptBytes);
    }
    const read = readNotebookFile(text);
    const errorFixture = new URL(`${caseName}.error.json`, CONFORMANCE);
    if (existsSync(errorFixture)) {
      // The message is the reference wording, which a reader need not match.
      const {code, line} = JSON.parse(readFileSync(errorFixture, 'utf8')) as {code: unknown; line: unknown};
      expect(read.problems).toEqual([expect.objectContaining({severity: 'error', code, line})]);
      expect(read.notebook).toBeUndefined();
      return;
    }
    const expected: unknown = JSON.parse(
      readFileSync(new URL(`${caseName}.expected.json`, CONFORMANCE), 'utf8')
    );
    if (read.notebook === undefined) {
      throw new Error(`Expected ${caseName} to read, not ${read.problems[0].code}.`);
    }
    const {notebook} = read;
    expect(toModelJson(notebook, read.problems)).toEqual(expected);

    const written = writeNotebookFile(notebook);
    const reread = requireNotebook(readNotebookFile(written).notebook);
    expect(toModelJson(reread, [])).toEqual(toModelJson(notebook, []));
    expect(writeNotebookFile(reread)).toBe(written);
    if (caseName.startsWith(LIBRARY_PREFIX)) {
      expect(written).toBe(text);
    }
  });
});

/*
 * Helpers.
 */

function requireNotebook(notebook: Notebook | undefined): Notebook {
  if (notebook === undefined) {
    throw new Error('Expected the file to read.');
  }
  return notebook;
}

/** A notebook as the specification's JSON model, where absent values are `null`. */
function toModelJson(notebook: Notebook, warnings: readonly NotebookWarning[]): unknown {
  return {
    version: 1,
    title: notebook.title,
    summary: notebook.summary,
    preview: notebook.preview ?? null,
    frontMatter: notebook.frontMatter,
    cells: notebook.cells.map(toCellJson),
    references: notebook.references,
    lock: {
      packages: toLockTablesJson(notebook.lock.packages),
      resolved: toLockTablesJson(notebook.lock.resolved),
      kept: notebook.lock.kept
    },
    warnings: warnings.map(({code, line, message}) => ({code, line, message}))
  };
}

function toCellJson(cell: Cell): unknown {
  const fields = {
    name: cell.name,
    language: cell.language,
    source: cell.source,
    read: cell.read ?? null,
    classes: cell.classes,
    attributes: cell.attributes,
    shell: cell.shell ?? null
  };
  if (cell.language === 'data') {
    return {...fields, key: cell.key ?? null, set: cell.set, types: cell.types};
  }
  if (cell.language === 'sql') {
    return {...fields, columns: cell.columns ?? null};
  }
  if (cell.language === 'r') {
    return {...fields, shares: cell.shares ?? null};
  }
  return fields;
}

function toLockTablesJson(tables: LockTables): unknown {
  return Object.fromEntries(
    Object.entries(tables).map(([ecosystem, entries]) => [
      ecosystem,
      Object.fromEntries(
        Object.entries(entries).map(([name, entry]) => [
          name,
          {version: entry.version, sha256: entry.sha256 ?? null}
        ])
      )
    ])
  );
}
