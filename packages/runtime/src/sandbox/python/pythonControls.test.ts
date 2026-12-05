import {computeSha256} from '@typerionlabs/python/hash';
import {afterEach, describe, expect, test} from 'vite-plus/test';

import {createBarrier} from '#/barrier.fixture.ts';
import type {FileAnswer} from '#/createRuntimeHost.ts';
import {disposers, readExport, runAndWait, SANDBOX_ORIGIN, startRuntime} from '#/runtimeHost.fixture.ts';
import {
  makeTypeScriptControl,
  readError,
  readFinished,
  readRefusal
} from '#/sandbox/nativeControls.fixture.ts';
import type {NativeValueControl} from '#/schemas/controls.ts';
import {MAX_CONTROLS} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const PYODIDE_TEST_TIMEOUT_MS = 90_000;

/** Each control, with what its value reads as in Python: its type's name and its `repr`. */
const EVERY_CONTROL = `import typerion.input as ui
speed = ui.slider(min=0, max=10, value=4)
band = ui.slider(min=0, max=10, value=(2, 6))
count = ui.number(value=3, min=0)
note = ui.text(value='hi')
day = ui.date(value='2026-10-29')
week = ui.date(value=('2026-10-26', '2026-11-01'))
launch = ui.datetime(value='2026-10-29T09:00', tz='America/New_York')
paint = ui.color(value='#4682B4')
fruit = ui.choice(options=['apple', 'pear'], value='pear')
fruits = ui.multiselect(options=['apple', 'pear'], value=['apple'])
shown = ui.toggle(value=True)
presses = ui.button(label='Again')
seconds = ui.play(duration=5)
READ = [
    ('speed', speed), ('band', band), ('count', count), ('note', note), ('day', day), ('week', week),
    ('paint', paint), ('fruit', fruit), ('fruits', fruits), ('shown', shown), ('presses', presses),
    ('seconds', seconds),
]
for _name, _value in READ:
    globals()[f'{_name}_read'] = f'{type(_value).__name__} {_value!r}'
launch_read = launch.isoformat()
__all__ = [f'{name}_read' for name, _ in READ] + ['launch_read']`;

const EXPECTED_READS = {
  speed: 'int 4',
  band: 'tuple (2, 6)',
  count: 'int 3',
  note: "str 'hi'",
  day: 'date datetime.date(2026, 10, 29)',
  week: 'tuple (datetime.date(2026, 10, 26), datetime.date(2026, 11, 1))',
  paint: "str '#4682b4'",
  fruit: "str 'pear'",
  fruits: "list ['apple']",
  shown: 'bool True',
  presses: 'int 0',
  seconds: 'int 0'
};

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('typerion.input value controls', () => {
  test(
    "each control's value reads as a Python value, and each takes the name it is assigned to",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [{name: 'knobs', language: 'python', source: EVERY_CONTROL}]);

      const finished = readFinished(runtime, 'knobs');
      const read = Object.fromEntries(
        Object.keys(EXPECTED_READS).map(name => [name, readExport(finished, 'knobs', `${name}_read`)])
      );
      expect(read).toEqual(
        Object.fromEntries(Object.entries(EXPECTED_READS).map(([name, text]) => [name, JSON.stringify(text)]))
      );
      expect(readExport(finished, 'knobs', 'launch_read')).toBe('"2026-10-29T09:00:00-04:00"');
      expect(finished.controls.map(control => [control.kind, control.label])).toEqual([
        ['slider', 'speed'],
        ['range', 'band'],
        ['number', 'count'],
        ['text', 'note'],
        ['date', 'day'],
        ['dateRange', 'week'],
        ['datetime', 'launch'],
        ['color', 'paint'],
        ['choice', 'fruit'],
        ['multiselect', 'fruits'],
        ['toggle', 'shown'],
        ['button', 'Again'],
        ['play', 'seconds']
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "a reader's move runs the cell again from the moved value, which a file control beside it keeps its place among",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'mixed',
          language: 'python',
          source: `import typerion.input as ui
upload = ui.file(accept=['.csv'])
speed = ui.slider(min=0, max=10, value=4)
doubled = speed * 2
__all__ = ['doubled']`
        }
      ]);
      expect(readFinished(runtime, 'mixed').controls.map(control => [control.id, control.kind])).toEqual([
        [0, 'file'],
        [1, 'slider']
      ]);

      const rerun = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'mixed' &&
          readExport(message, 'mixed', 'doubled') === '14'
      );
      runtime.host.setControl('mixed', 1, 7);
      await rerun;
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'a cell that fails keeps its slider and the file control beside it, so moving the slider back runs it again',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'guard',
          language: 'python',
          source: `import typerion.input as ui
upload = ui.file(accept=['.csv'])
speed = ui.slider(min=0, max=10, value=4)
if speed > 5:
    raise ValueError('too fast')
doubled = speed * 2
__all__ = ['doubled']`
        }
      ]);

      const failed = runtime.waitFor(message => message.type === 'cell-failed' && message.name === 'guard');
      runtime.host.setControl('guard', 1, 7);
      const failure = await failed;
      expect(failure.type === 'cell-failed' && failure.error).toContain('too fast');
      expect(
        failure.type === 'cell-failed' && failure.controls?.map(control => [control.id, control.kind])
      ).toEqual([
        [0, 'file'],
        [1, 'slider']
      ]);
      expect(
        failure.type === 'cell-failed' &&
          failure.controlState?.map(snapshot => [
            snapshot.id,
            snapshot.kind,
            snapshot.kind === 'file' ? 'file' : snapshot.value
          ])
      ).toEqual([
        [0, 'file', 'file'],
        [1, 'slider', 7]
      ]);

      const recovered = runtime.waitFor(message => readExport(message, 'guard', 'doubled') === '6');
      runtime.host.setControl('guard', 1, 3);
      await recovered;
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "a skipped hour reads as the moment TypeScript's control holds it as",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'spring',
          language: 'python',
          source: `import typerion.input as ui
launch = ui.datetime(value='2026-03-08T02:30', tz='America/New_York')
epoch_ms = round(launch.timestamp() * 1000)
__all__ = ['epoch_ms']`
        }
      ]);

      const held = makeTypeScriptControl('datetime', {
        value: '2026-03-08T02:30',
        timeZone: 'America/New_York'
      });
      expect(readExport(readFinished(runtime, 'spring'), 'spring', 'epoch_ms')).toBe(
        String((held as Date).getTime())
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'refuses in the words TypeScript uses, so the two languages cannot drift',
    async () => {
      const refusals: readonly (readonly [NativeValueControl['kind'], string, Record<string, unknown>])[] = [
        ['slider', 'ui.slider(min=5, max=1, value=3)', {min: 5, max: 1, value: 3}],
        ['number', "ui.number(value='x')", {value: 'x'}],
        ['text', 'ui.text(value="hi", lines=0)', {value: 'hi', lines: 0}],
        ['date', "ui.date(value='soon')", {value: 'soon'}],
        ['color', "ui.color(value='blue')", {value: 'blue'}],
        ['choice', "ui.choice(options=['a'], value='b')", {options: ['a'], value: 'b'}],
        ['multiselect', 'ui.multiselect(options=[1, 2], value=[1])', {options: [1, 2], value: [1]}]
      ];
      const runtime = startRuntime();
      await runAndWait(
        runtime,
        refusals.map(([kind, call]) => ({
          name: `refused_${kind}`,
          language: 'python',
          source: `import typerion.input as ui\n${call}`
        }))
      );

      for (const [kind, , options] of refusals) {
        expect(readError(runtime, `refused_${kind}`)).toContain(readRefusal(kind, options));
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "refuses an unknown zone in TypeScript's sentence, naming Python's tz for its timeZone",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'zone',
          language: 'python',
          source: "import typerion.input as ui\nui.datetime(value='2026-10-29T09:00', tz='Mars/Base')"
        }
      ]);

      const typeScript = readRefusal('datetime', {value: '2026-10-29T09:00', timeZone: 'Mars/Base'});
      expect(typeScript).toBe("datetime's timeZone, Mars/Base, isn't a zone such as 'Europe/London'.");
      expect(readError(runtime, 'zone')).toContain(
        "datetime's tz, 'Mars/Base', isn't a zone such as 'Europe/London'."
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
  test(
    'a playing clock runs its cell again as it moves, and autoplay plays in the Worker',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'clock',
          language: 'python',
          source: `import typerion.input as ui
seconds = ui.play(duration=5, autoplay=True)
tenths = round(seconds * 10)
__all__ = ['tenths']`
        }
      ]);
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'clock' &&
          Number(readExport(message, 'clock', 'tenths')) > 0
      );
      runtime.host.tick(100);
      runtime.host.tick(100);
      await moved;
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'a slider change queued behind a clock tick refreshes a hidden reader',
    async () => {
      const bytes = new TextEncoder().encode('7\n');
      const sha256 = await computeSha256(bytes, 'hex');
      const requested = createBarrier<string>();
      const file = createBarrier<FileAnswer>();
      const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
        readDataFile: pin => {
          requested.resolve(pin);
          return file.promise;
        }
      });
      try {
        const runId = runtime.host.run(
          [
            {
              name: 'clock',
              language: 'python',
              source: `import typerion.input as ui
seconds = ui.play(duration=5, autoplay=True)
speed = ui.slider(min=0, max=10, value=0)
answer = speed * 10 + round(seconds * 10)
__all__ = ['answer']`
            },
            {
              name: 'reader',
              javascript: "import {answer} from 'cell:clock';\nexport const reading = answer;"
            },
            {
              name: 'blocker',
              language: 'python',
              source: "value = int(open('data/value.txt').read())\n__all__ = ['value']"
            }
          ],
          undefined,
          {files: {'data/value.txt': sha256}, heldCells: ['blocker']}
        );
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
        expect(readExport(readFinished(runtime, 'reader'), 'reader', 'reading')).toBe('0');

        runtime.host.setVisible('reader', false);
        runtime.host.startCells(['blocker']);
        expect(await requested.promise).toBe(sha256);
        const boundary = runtime.messages.length;
        runtime.host.tick(100);
        runtime.host.setControl('clock', 1, 5);
        file.resolve({kind: 'file', bytes});

        await runtime.waitFor(message => readExport(message, 'reader', 'reading') === '51');
        expect(
          runtime.messages.slice(boundary).flatMap(message => readExport(message, 'clock', 'answer') ?? [])
        ).toEqual(['51']);
      } finally {
        file.resolve({kind: 'file', bytes});
        runtime.host.dispose();
        runtime.frame.remove();
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'same-label file and slider keep reader moves until the approved default-change reset',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'shared',
          language: 'python',
          source: `import typerion.input as ui
upload = ui.file(label='Pick')
speed = ui.slider(min=0, max=10, value=4, label='Pick')
__all__ = ['speed']`
        }
      ]);
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'shared' &&
          readExport(message, 'shared', 'speed') === '7'
      );
      runtime.host.setControl('shared', 1, 7);
      await moved;
      const again = runtime.waitFor(
        message => message.type === 'cell-finished' && message.name === 'shared' && message.runId > 0
      );
      runtime.host.run([
        {
          name: 'shared',
          language: 'python',
          source: `import typerion.input as ui
upload = ui.file(label='Pick')
speed = ui.slider(min=0, max=10, value=5, label='Pick')
__all__ = ['speed']`
        }
      ]);
      expect(readExport(await again, 'shared', 'speed')).toBe('5');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "refuses one control past the cell's cap in TypeScript's words",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'crowded',
          language: 'python',
          source: `import typerion.input as ui
for index in range(${MAX_CONTROLS + 1}):
    ui.toggle(value=True, label=f'Toggle {index}')`
        }
      ]);

      expect(readError(runtime, 'crowded')).toContain(`A cell makes at most ${MAX_CONTROLS} controls.`);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
});
