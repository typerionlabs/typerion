import {afterEach, describe, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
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

const WEBR_TEST_TIMEOUT_MS = 120_000;

/** Each control's call, by the name it is assigned to. */
const EVERY_CONTROL = {
  speed: 'typerion::slider(min = 0, max = 10, value = 4)',
  band: 'typerion::slider(min = 0, max = 10, value = c(2, 6))',
  count: 'typerion::number(value = 3, min = 0)',
  note: 'typerion::text(value = "hi")',
  day: 'typerion::date(value = "2026-10-29")',
  week: 'typerion::date(value = as.Date(c("2026-10-26", "2026-11-01")))',
  launch: 'typerion::datetime(value = "2026-10-29T09:00", tz = "America/New_York")',
  paint: 'typerion::color(value = "#4682B4")',
  fruit: 'typerion::choice(options = c("apple", "pear"), value = "pear")',
  fruits: 'typerion::multiselect(options = c("apple", "pear", "plum"), value = c("apple", "plum"))',
  shown: 'typerion::toggle(value = TRUE)',
  presses: 'typerion::button(label = "Again")',
  seconds: 'typerion::play(duration = 5)'
};

/** What each control's value reads as in R: its class, then its values as `format` gives them. */
const EXPECTED_READS = {
  speed: 'numeric 4',
  band: 'numeric 2,6',
  count: 'numeric 3',
  note: 'character hi',
  day: 'Date 2026-10-29',
  week: 'Date 2026-10-26,2026-11-01',
  launch: 'POSIXct/POSIXt 2026-10-29T09:00:00-0400 America/New_York',
  paint: 'character #4682b4',
  fruit: 'character pear',
  fruits: 'character apple,plum',
  shown: 'logical TRUE',
  presses: 'integer 0',
  seconds: 'numeric 0'
};

const READ_EVERY_CONTROL = [
  'read <- function(x) {',
  '  shown <- if (inherits(x, "POSIXct")) paste(format(x, "%Y-%m-%dT%H:%M:%S%z"), attr(x, "tzone")) else as.character(x)',
  '  paste(paste(class(x), collapse = "/"), paste(shown, collapse = ","))',
  '}',
  ...Object.entries(EVERY_CONTROL).map(([name, call]) => `${name} <- ${call}`),
  ...Object.keys(EVERY_CONTROL).map(name => `#' @export\n${name}_read <- read(${name})`)
].join('\n');

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('typerion R value controls', () => {
  test(
    "each control's value reads as an R value, and each takes the name it is assigned to",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [{name: 'knobs', language: 'r', source: READ_EVERY_CONTROL}]);

      const finished = readFinished(runtime, 'knobs');
      const read = Object.fromEntries(
        Object.keys(EXPECTED_READS).map(name => [name, readExport(finished, 'knobs', `${name}_read`)])
      );
      expect(read).toEqual(
        Object.fromEntries(Object.entries(EXPECTED_READS).map(([name, text]) => [name, JSON.stringify(text)]))
      );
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
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'a label defaults to the name only a direct assignment gives it',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'labels',
          language: 'r',
          source: `speed <- typerion::slider(min = 0, max = 10, value = 4)
typerion::slider(min = 0, max = 10, value = 5)
given <- typerion::slider(min = 0, max = 10, value = 6, label = "Given")
wrapped <- identity(typerion::slider(min = 0, max = 10, value = 7))`
        }
      ]);

      expect(readFinished(runtime, 'labels').controls.map(control => control.label)).toEqual([
        'speed',
        undefined,
        'Given',
        undefined
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "a reader's move runs the cell again from the moved value, which a file control beside it keeps its place among",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'mixed',
          language: 'r',
          source: `upload <- typerion::file(accept = ".csv")
speed <- typerion::slider(min = 0, max = 10, value = 4)
#' @export
doubled <- speed * 2`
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
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'a playing clock runs its cell again as it moves',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'clock',
          language: 'r',
          source: `seconds <- typerion::play(duration = 5, autoplay = TRUE)
#' @export
tenths <- round(seconds * 10)`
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
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "a skipped hour reads as the moment TypeScript's control holds it as",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'spring',
          language: 'r',
          source: `launch <- typerion::datetime(value = "2026-03-08T02:30", tz = "America/New_York")
#' @export
epoch_ms <- round(as.numeric(launch) * 1000)`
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
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'refuses in the words TypeScript uses, so the two languages cannot drift',
    async () => {
      const refusals: readonly (readonly [NativeValueControl['kind'], string, Record<string, unknown>])[] = [
        ['slider', 'typerion::slider(min = 5, max = 1, value = 3)', {min: 5, max: 1, value: 3}],
        ['number', 'typerion::number(value = "x")', {value: 'x'}],
        ['text', 'typerion::text(value = "hi", lines = 0)', {value: 'hi', lines: 0}],
        ['date', 'typerion::date(value = "soon")', {value: 'soon'}],
        ['color', 'typerion::color(value = "blue")', {value: 'blue'}],
        ['choice', 'typerion::choice(options = "a", value = "b")', {options: ['a'], value: 'b'}],
        ['multiselect', 'typerion::multiselect(options = c(1, 2), value = 1)', {options: [1, 2], value: [1]}]
      ];
      const runtime = startRuntime();
      await runAndWait(
        runtime,
        refusals.map(([kind, call]) => ({name: `refused_${kind}`, language: 'r', source: call}))
      );

      for (const [kind, , options] of refusals) {
        expect(readError(runtime, `refused_${kind}`)).toContain(readRefusal(kind, options));
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "refuses an unknown zone in TypeScript's sentence, naming R's tz for its timeZone",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'zone',
          language: 'r',
          source: 'typerion::datetime(value = "2026-10-29T09:00", tz = "Mars/Base")'
        }
      ]);

      const typeScript = readRefusal('datetime', {value: '2026-10-29T09:00', timeZone: 'Mars/Base'});
      expect(typeScript).toBe("datetime's timeZone, Mars/Base, isn't a zone such as 'Europe/London'.");
      expect(readError(runtime, 'zone')).toContain(
        "datetime's tz, 'Mars/Base', isn't a zone such as 'Europe/London'."
      );
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "refuses one control past the cell's cap in TypeScript's words",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'crowded',
          language: 'r',
          source: `for (index in 0:${MAX_CONTROLS}) typerion::toggle(value = TRUE, label = paste("Toggle", index))`
        }
      ]);

      expect(readError(runtime, 'crowded')).toContain(`A cell makes at most ${MAX_CONTROLS} controls.`);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'reads no picks as a zero-length vector, from `c()` too, and empty text as ""',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'empty',
          language: 'r',
          source: `picks <- typerion::multiselect(options = c("a", "b"), value = c())
note <- typerion::text(value = "")
#' @export
read <- paste(class(picks), length(picks), class(note), length(note), nchar(note))`
        }
      ]);
      expect(readExport(readFinished(runtime, 'empty'), 'empty', 'read')).toBe('"character 0 character 1 0"');

      const picked = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'empty' &&
          readExport(message, 'empty', 'read') === '"character 1 character 1 0"'
      );
      runtime.host.setControl('empty', 0, ['b']);
      await picked;
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "a failed cell keeps the controls it made, so a reader's move back runs it again",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'fragile',
          language: 'r',
          source: `speed <- typerion::slider(min = 0, max = 10, value = 7)
if (speed > 5) stop("too fast")
#' @export
doubled <- speed * 2`
        }
      ]);
      const failed = runtime.messages.findLast(
        message => message.type === 'cell-failed' && message.name === 'fragile'
      );
      expect(failed).toMatchObject({controls: [{kind: 'slider', label: 'speed', value: 7}]});

      const rerun = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'fragile' &&
          readExport(message, 'fragile', 'doubled') === '6'
      );
      runtime.host.setControl('fragile', 0, 3);
      await rerun;
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "a slider sharing a file control's label, beside a chosen file, still reads the reader's move",
    async () => {
      const source = (value: number) => `upload <- typerion::file(accept = ".csv", label = "Pick")
speed <- typerion::slider(min = 0, max = 10, value = ${value}, label = "Pick")
#' @export
doubled <- speed * 2`;
      const runtime = startRuntime();
      await runAndWait(runtime, [{name: 'shared', language: 'r', source: source(4)}]);
      const chooser = readFinished(runtime, 'shared').controls.find(control => control.kind === 'file');
      if (chooser === undefined) {
        throw new Error('The cell drew no file control.');
      }
      const chosen = runtime.waitFor(
        message => message.type === 'cell-finished' && message.name === 'shared'
      );
      runtime.host.setControl('shared', chooser.id, {
        files: [new File(['a,b\n1,2\n'], 'kept.csv', {type: 'text/csv'})],
        key: chooser.key,
        revision: 1
      });
      await chosen;

      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'shared' &&
          readExport(message, 'shared', 'doubled') === '14'
      );
      runtime.host.setControl('shared', 1, 7);
      await moved;
      const edited = runtime.waitFor(
        message => message.type === 'cell-finished' && message.name === 'shared' && message.runId > 0
      );
      runtime.host.run([{name: 'shared', language: 'r', source: source(5)}]);
      expect(readExport(await edited, 'shared', 'doubled')).toBe('14');
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "refuses an option R can't send, naming it, rather than dropping it",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'complex', language: 'r', source: 'typerion::slider(min = 0, max = 10, value = 4, step = 1i)'}
      ]);

      expect(readError(runtime, 'complex')).toContain(
        "slider's step must be a number, text, TRUE or FALSE, or a date, and it is complex."
      );
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "keeps a choice item's fields and reads a POSIXlt as the moment it names",
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'shapes',
          language: 'r',
          source: `fruit <- typerion::choice(
  options = list(list(value = "a", label = "Apple", icon = NULL), list(value = "b", label = "Banana")),
  value = "b"
)
day <- typerion::date(value = as.POSIXlt("2026-10-29", tz = "UTC"))
#' @export
read <- paste(fruit, format(day))`
        }
      ]);

      const finished = readFinished(runtime, 'shapes');
      expect(readExport(finished, 'shapes', 'read')).toBe('"b 2026-10-29"');
      expect(finished.controls[0]).toMatchObject({
        kind: 'choice',
        options: [
          {value: 'a', label: 'Apple'},
          {value: 'b', label: 'Banana'}
        ]
      });
    },
    WEBR_TEST_TIMEOUT_MS
  );
});
