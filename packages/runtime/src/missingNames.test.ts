import {afterEach, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

test('teaches a TypeScript cell import without sharing globals', async () => {
  const runtime = startRuntime();
  await runAndWait(runtime, [
    {name: 'source', javascript: 'export const rows = [1, 2];'},
    {name: 'use', javascript: 'export const total = rows.length;'}
  ]);
  expect(runtime.messages.find(message => message.type === 'cell-failed')).toMatchObject({
    name: 'use',
    error: expect.stringContaining(
      "Each cell imports what it uses, so add `import {rows} from 'cell:source'` in this cell."
    )
  });
  await runAndWait(runtime, [
    {name: 'source', javascript: 'export const rows = [1, 2];'},
    {name: 'use', javascript: "import {rows} from 'cell:source'; export const total = rows.length;"}
  ]);
  expect(runtime.messages.flatMap(message => readExport(message, 'use', 'total') ?? [])).toEqual(['2']);
});

test.each([
  {
    language: 'python',
    producer: 'import pandas as pd',
    consumer: 'total = len(pd.DataFrame({"sales": [1, 2]}))\n__all__ = ["total"]',
    line: 'import pandas as pd'
  },
  {
    language: 'r',
    producer: "#' @export\nrows <- c(1, 2)",
    consumer: "#' @export\ntotal <- length(rows)",
    line: 'rows <- cell.source::rows'
  }
] as const)(
  'teaches the actual $language import and recovers when it is added',
  async ({language, producer, consumer, line}) => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'source', language, source: producer},
      {name: 'use', language, source: consumer}
    ]);
    expect(runtime.messages.find(message => message.type === 'cell-failed')).toMatchObject({
      name: 'use',
      error: expect.stringContaining(`Each cell imports what it uses, so add \`${line}\` in this cell.`)
    });
    await runAndWait(runtime, [
      {name: 'source', language, source: producer},
      {name: 'use', language, source: `${line}\n${consumer}`}
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'use', 'total') ?? [])).toEqual(['2']);
  },
  180_000
);
