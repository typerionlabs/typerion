import {afterEach, describe, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type RenamedNotebook = {
  /** A cell with a random value, which reads nothing that changes. */
  readonly keeper: (name: string) => RunCell;
  /** A cell that reads the slider `gate` and shares `double`. */
  readonly follower: (name: string) => RunCell;
  /** A cell that reads both by the names given and shares `seen`, the keeper's value and the double. */
  readonly reader: (keeper: string, follower: string) => RunCell;
};

/*
 * Constants.
 */

/** Python and R load their engines in the first test that runs them. */
const NATIVE_TIMEOUT_MS = 180_000;

const GATE: RunCell = {
  name: 'gate',
  javascript: `import {slider} from 'typerion:input';
export const gate = slider({value: 1, min: 1, max: 3, step: 1});`
};

const TYPESCRIPT_READER = (keeper: string, follower: string, read: string): RunCell => ({
  name: 'reader',
  javascript: `import {${read === 'value' ? 'value' : 'rows'} as kept} from 'cell:${keeper}';
import {double} from 'cell:${follower}';
export const seen = String(${read === 'value' ? 'kept' : 'kept[0].value'}) + ':' + String(double);`
});

const NOTEBOOKS: Readonly<Record<string, RenamedNotebook>> = {
  typescript: {
    keeper: name => ({name, javascript: 'export const value = String(Math.random());'}),
    follower: name => ({
      name,
      javascript: `import {gate} from 'cell:gate';\nexport const double = gate.get() * 2;`
    }),
    reader: (keeper, follower) => TYPESCRIPT_READER(keeper, follower, 'value')
  },
  sql: {
    keeper: name => ({
      name,
      language: 'sql',
      javascript: `import {query} from 'typerion:sql';
export const rows = await query('select random()::varchar as value');`
    }),
    follower: name => ({
      name,
      language: 'sql',
      javascript: `import {query} from 'typerion:sql';
import {gate as $v0} from 'cell:gate';
const result = await query('select $cell.gate.gate * 2 as double', {}, {'cell.gate.gate': $v0});
export const double = result[0].double;`
    }),
    reader: (keeper, follower) => TYPESCRIPT_READER(keeper, follower, 'rows')
  },
  python: {
    keeper: name => ({
      name,
      language: 'python',
      source: "import random\nvalue = repr(random.random())\n__all__ = ['value']"
    }),
    follower: name => ({
      name,
      language: 'python',
      source: "from cell.gate import gate\ndouble = int(gate) * 2\n__all__ = ['double']"
    }),
    reader: (keeper, follower) => ({
      name: 'reader',
      language: 'python',
      source: `from cell.${keeper} import value\nfrom cell.${follower} import double\nseen = f'{value}:{double}'\n__all__ = ['seen']`
    })
  },
  r: {
    keeper: name => ({
      name,
      language: 'r',
      source: "#' @export\nvalue <- format(runif(1), digits = 15)"
    }),
    follower: name => ({
      name,
      language: 'r',
      source: "#' @export\ndouble <- as.integer(cell.gate::gate) * 2L"
    }),
    reader: (keeper, follower) => ({
      name: 'reader',
      language: 'r',
      source: `#' @export\nseen <- paste0(cell.${keeper}::value, ":", cell.${follower}::double)`
    })
  },
  lua: {
    keeper: name => ({
      name,
      language: 'lua',
      source: 'return {value = tostring(math.random())}'
    }),
    follower: name => ({
      name,
      language: 'lua',
      source: 'local input = require("cell.gate")\nreturn {double = math.floor(input.gate) * 2}'
    }),
    reader: (keeper, follower) => ({
      name: 'reader',
      language: 'lua',
      source: `local keeper = require("cell.${keeper}")\nlocal follower = require("cell.${follower}")\nreturn {seen = keeper.value .. ":" .. follower.double}`
    })
  }
};

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

describe.each(Object.entries(NOTEBOOKS))('a renamed %s cell', (_language, notebook) => {
  test(
    'keeps its value and runs nothing, through two quick renames, until an upstream move reruns it once',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        GATE,
        notebook.keeper('keeper'),
        notebook.follower('follower'),
        notebook.reader('keeper', 'follower')
      ]);
      expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      const first = readLatestExport(runtime, 'reader', 'seen');
      const [value, double] = splitSeen(first);
      expect(double).toBe('2');

      const renamedAt = runtime.messages.length;
      expect(runtime.host.renameCell('keeper', 'between')).toBe(true);
      expect(runtime.host.renameCell('between', 'kept')).toBe(true);
      expect(runtime.host.renameCell('follower', 'followed')).toBe(true);
      const runId = runtime.host.run(
        [GATE, notebook.keeper('kept'), notebook.follower('followed'), notebook.reader('kept', 'followed')],
        new Map(),
        {execute: []}
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      expect(countStarts(runtime.messages.slice(renamedAt))).toEqual(new Map());

      const movedAt = runtime.messages.length;
      runtime.host.setControl('gate', 0, 2);
      const moved = await runtime.waitFor(
        message =>
          runtime.messages.indexOf(message) >= movedAt &&
          message.type === 'cell-finished' &&
          message.name === 'reader'
      );
      expect(splitSeen(readExport(moved, 'reader', 'seen') ?? '')).toEqual([value, '4']);
      expect(countStarts(runtime.messages.slice(movedAt))).toEqual(
        new Map([
          ['followed', 1],
          ['reader', 1]
        ])
      );
      expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    },
    NATIVE_TIMEOUT_MS
  );
});

test('a rename leaves a slow cell unrun, and its readers read its value at once', async () => {
  const runtime = startRuntime();
  const slow = (name: string): RunCell => ({
    name,
    javascript: `export const value = await new Promise(resolve => {
  globalThis.slowRuns = (globalThis.slowRuns ?? 0) + 1;
  globalThis.releaseSlow = () => resolve(globalThis.slowRuns);
  if (globalThis.slowRuns === 1) { setTimeout(() => globalThis.releaseSlow(), 0); }
});`
  });
  const reader = (read: string): RunCell => ({
    name: 'reader',
    javascript: `import {value} from 'cell:${read}';\nimport {gate} from 'cell:gate';\nexport const seen = value + ':' + gate.get();`
  });
  await runAndWait(runtime, [GATE, slow('slow'), reader('slow')]);
  expect(readLatestExport(runtime, 'reader', 'seen')).toBe('"1:1"');

  const renamedAt = runtime.messages.length;
  expect(runtime.host.renameCell('slow', 'renamed')).toBe(true);
  const runId = runtime.host.run([GATE, slow('renamed'), reader('renamed')], new Map(), {execute: []});
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  runtime.host.setControl('gate', 0, 3);
  await runtime.waitFor(
    message =>
      runtime.messages.indexOf(message) >= renamedAt &&
      message.type === 'cell-finished' &&
      message.name === 'reader'
  );
  // A second run of the slow cell would wait for a release that never comes.
  expect(readLatestExport(runtime, 'reader', 'seen')).toBe('"1:3"');
  expect(countStarts(runtime.messages.slice(renamedAt)).get('renamed')).toBeUndefined();
});

/*
 * Helpers.
 */

function countStarts(messages: readonly RuntimeMessage[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const message of messages) {
    if (message.type === 'cell-started') {
      counts.set(message.name, (counts.get(message.name) ?? 0) + 1);
    }
  }
  return counts;
}

function readLatestExport(runtime: Runtime, cellName: string, exportName: string): string {
  const preview = runtime.messages.flatMap(message => readExport(message, cellName, exportName) ?? []).at(-1);
  if (preview === undefined) {
    throw new Error(`cell:${cellName} never shared \`${exportName}\`.`);
  }
  return preview;
}

/** A shared `seen` preview's keeper value and double, without the quotes a preview puts on text. */
function splitSeen(preview: string): readonly [string, string] {
  const text = preview.replace(/^"|"$/g, '');
  const separator = text.lastIndexOf(':');
  return [text.slice(0, separator), text.slice(separator + 1)];
}
