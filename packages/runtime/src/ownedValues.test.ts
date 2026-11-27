import {afterEach, describe, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';

/*
 * Constants.
 */

const OWNERSHIP = 'Imported values belong to the cell that made them. Copy the value to change it.';

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

describe('cell-owned data in the runtime', () => {
  test('rejects unchecked writes and mutable-parameter escapes without damaging the producer', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'source', javascript: 'export const data = {nested:{n:1}}; data.nested.n = 2;'},
      {
        name: 'writer',
        javascript: `import {data} from 'cell:source'; function change(value) {value.nested.n = 3;} change(data);`
      },
      {name: 'reader', javascript: `import {data} from 'cell:source'; export const seen = data.nested.n;`}
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'writer', error: expect.stringContaining(OWNERSHIP)}
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toEqual(['2']);
  });

  test('protects data-cell aliases and SQL rows at the same publication boundary', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'data', javascript: `export const rows = [{n:1}]; export const byKey = {one:rows[0]};`},
      {name: 'writer', javascript: `import {byKey} from 'cell:data'; byKey.one.n = 2;`},
      {
        name: 'query',
        language: 'sql',
        javascript: `import {query} from 'typerion:sql'; export const rows = await query('SELECT 3 AS n');`
      },
      {name: 'sql-writer', javascript: `import {rows} from 'cell:query'; rows[0].n = 4;`},
      {
        name: 'reader',
        javascript: `import {rows as data} from 'cell:data'; import {rows as sql} from 'cell:query'; export const seen = [data[0].n, Number(sql[0].n)];`
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'writer', error: expect.stringContaining(OWNERSHIP)},
      {name: 'sql-writer', error: expect.stringContaining(OWNERSHIP)}
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toEqual([
      '[1, 3]'
    ]);
  }, 180_000);

  test.each([
    {language: 'python', source: 'data = {"nested": {"n": 1}}\n__all__ = ["data"]'},
    {language: 'r', source: "#' @export\ndata <- list(nested = list(n = 1))"}
  ] as const)(
    'protects converted $language snapshots',
    async ({language, source}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'source', language, source},
        {name: 'writer', javascript: `import {data} from 'cell:source'; data.nested.n = 2;`},
        {name: 'reader', javascript: `import {data} from 'cell:source'; export const seen = data.nested.n;`}
      ]);
      expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
        {name: 'writer', error: expect.stringContaining(OWNERSHIP)}
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toEqual(['1']);
    },
    180_000
  );

  test.each([
    {
      language: 'python',
      source: 'data = {"nested": [1]}\n__all__ = ["data"]',
      writer:
        'from cell.source import data\ndata["nested"][0] = 2\nseen = data["nested"][0]\n__all__ = ["seen"]',
      reader:
        'from cell.source import data\nfrom cell.writer import seen as changed\nassert changed == 2\nseen = data["nested"][0]\n__all__ = ["seen"]'
    },
    {
      language: 'r',
      source: "#' @export\ndata <- list(nested = c(1))",
      writer: "data <- cell.source::data\ndata$nested[1] <- 2\n#' @export\nseen <- data$nested[1]",
      reader: "stopifnot(cell.writer::seen == 2)\n#' @export\nseen <- cell.source::data$nested[1]"
    }
  ] as const)(
    'keeps native $language reader writes private, as the guide promises',
    async ({language, source, writer, reader}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'source', language, source},
        {name: 'writer', language, source: writer},
        {name: 'reader', language, source: reader}
      ]);
      expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(runtime.messages.flatMap(message => readExport(message, 'writer', 'seen') ?? [])).toEqual(['2']);
      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toEqual(['1']);
    },
    180_000
  );

  test('keeps exported handles live and freezes each replacement payload', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'source',
        javascript: `import {signal} from 'typerion:signal'; export const state = signal({nested:{n:1}});`
      },
      {name: 'writer', javascript: `import {state} from 'cell:source'; state.get().nested.n = 2;`},
      {name: 'setter', javascript: `import {state} from 'cell:source'; state.set({nested:{n:3}});`},
      {
        name: 'reader',
        javascript: `import {state} from 'cell:source'; export const seen = state.get().nested.n;`
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'writer', error: expect.stringContaining(OWNERSHIP)}
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toContain('3');
  });
});
