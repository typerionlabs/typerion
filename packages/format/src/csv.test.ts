import {Worker} from 'node:worker_threads';

import fc from 'fast-check';
import {describe, expect, it} from 'vite-plus/test';

import {parseCsv, readCsvHeader} from '#/csv.ts';
import {findCsvSyntaxProblem, writeCsv} from '#/data.ts';

/*
 * Constants.
 */

const CSV_GRAMMAR_SEED = 0x435356;
const CSV_GRAMMAR_RUNS = 300;
const RESOURCE_INPUT_BYTES = 10 * 1024 * 1024;
const RESOURCE_HEAP_MIB = 64;

/*
 * Tests.
 */

describe('CSV grammar', () => {
  it('keeps original UTF16 spans through CRLF and multiline quoted fields', () => {
    const source = 'name,note\r\n🪐,"a\r\nb, ""c"""\r\n';
    const parsed = parseCsv(source);
    expect(parsed.problem).toBeUndefined();
    const field = parsed.records[1]?.[1];
    expect(field?.value).toBe('a\r\nb, "c"');
    expect(source.slice(field?.from, field?.to)).toBe('"a\r\nb, ""c"""');
    expect(parsed.records[1]?.[0]).toEqual({value: '🪐', from: 11, to: 13});
    expect(parsed.records).toHaveLength(2);
  });

  it('distinguishes a final newline, a blank record and a trailing empty field', () => {
    expect(parseCsv('a,b\n1,\n').records.map(row => row.map(field => field.value))).toEqual([
      ['a', 'b'],
      ['1', '']
    ]);
    expect(
      parseCsv('a,b\n1,\n\n')
        .records.at(-1)
        ?.map(field => field.value)
    ).toEqual(['']);
    expect(writeCsv([['a'], ['']])).toBe('a\n""');
    expect(parseCsv(writeCsv([['a'], ['']])).records.at(-1)?.[0]?.value).toBe('');
  });

  it('reports the original unclosed quote span without dropping completed records', () => {
    const source = 'a,b\r\n1,2\r\n3,"open';
    const parsed = parseCsv(source);
    expect(parsed.records).toHaveLength(2);
    expect(parsed.problem).toMatchObject({
      from: source.indexOf('"'),
      to: source.length
    });
  });
});

describe('first CSV record', () => {
  it('stops before malformed body rows and retains quoted-prefix boundaries', () => {
    const source = '"a""b"tail,c\r\n"open';
    const header = readCsvHeader(source);
    const [first] = header.fields;

    expect(header.problem).toBeUndefined();
    expect(header.fields.map(field => field.value)).toEqual(['a"btail', 'c']);
    expect(header.end).toBe(source.indexOf('\r'));
    expect(source.slice(first?.from, first?.quotedEnd)).toBe('"a""b"');
    expect(first?.quotedValue).toBe('a"b');
    expect(parseCsv(source).problem).toMatchObject({from: source.indexOf('"open'), to: source.length});
  });

  it('distinguishes no records from a quoted empty name and a trailing empty header', () => {
    expect(readCsvHeader('').fields).toEqual([]);
    expect(readCsvHeader('""').fields.map(field => field.value)).toEqual(['']);
    expect(readCsvHeader('first,\nvalue,last').fields.map(field => field.value)).toEqual(['first', '']);
  });

  it('keeps CRLF inside a quoted header instead of ending its record', () => {
    const source = '"two\r\nlines",next\r\nvalue,other';
    const header = readCsvHeader(source);

    expect(header.fields.map(field => field.value)).toEqual(['two\r\nlines', 'next']);
    expect(header.end).toBe(source.indexOf('\r\nvalue'));
  });
});

describe('CSV syntax without a table', () => {
  it('accepts ragged records and preserves quoted tails in either delimiter', () => {
    expect(findCsvSyntaxProblem('a,b\n1\n2,3,4\n')).toBeUndefined();
    expect(findCsvSyntaxProblem('a\tb\r\n1\r\n2\t3\t4', '\t')).toBeUndefined();
    expect(findCsvSyntaxProblem('"a""b"tail,c\r\n1')).toBeUndefined();
  });

  it('reports a late unclosed quote at its original UTF16 span', () => {
    const source = 'name,note\r\n🪐,value\r\nmilo,"open';
    expect(findCsvSyntaxProblem(source)).toEqual({
      from: source.indexOf('"open'),
      to: source.length,
      message: 'A quoted value has no closing quote.'
    });
  });

  it('agrees with the value reader across arbitrary quote and record boundaries', () => {
    const source = fc
      .array(fc.constantFrom('a', '"', ',', '\t', '\r', '\n', '🪐'), {
        maxLength: 120
      })
      .map(parts => parts.join(''));
    fc.assert(
      fc.property(source, fc.constantFrom(',', '\t'), (text, delimiter) => {
        expect(findCsvSyntaxProblem(text, delimiter)).toEqual(parseCsv(text, delimiter).problem);
      }),
      {seed: CSV_GRAMMAR_SEED, numRuns: CSV_GRAMMAR_RUNS}
    );
  });

  it('checks millions of fields and escapes inside a bounded native heap', async () => {
    expect(await readBoundedSyntaxCases()).toEqual({
      plain: undefined,
      escaped: undefined,
      late: {
        from: RESOURCE_INPUT_BYTES,
        to: RESOURCE_INPUT_BYTES + '"open'.length,
        message: 'A quoted value has no closing quote.'
      }
    });
  });
});

/*
 * Helpers.
 */

/** @sideEffect Runs and stops a heap-limited native scanner worker. */
async function readBoundedSyntaxCases(): Promise<unknown> {
  const entry = new URL('./csv.ts', import.meta.url).href;
  const code = `
    import {parentPort} from 'node:worker_threads';
    import {findCsvSyntaxProblem} from ${JSON.stringify(entry)};
    const source = ','.repeat(${RESOURCE_INPUT_BYTES});
    const plain = findCsvSyntaxProblem(source);
    const late = findCsvSyntaxProblem(source + '"open');
    const escaped = findCsvSyntaxProblem('"' + '""'.repeat(${RESOURCE_INPUT_BYTES / 2}) + '"');
    parentPort.postMessage({plain, escaped, late});
  `;
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(code)), {
    execArgv: [],
    resourceLimits: {maxOldGenerationSizeMb: RESOURCE_HEAP_MIB}
  });
  try {
    return await new Promise<unknown>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', code => {
        reject(new Error('The bounded CSV worker exited without a result: ' + code + '.'));
      });
    });
  } finally {
    await worker.terminate();
  }
}
