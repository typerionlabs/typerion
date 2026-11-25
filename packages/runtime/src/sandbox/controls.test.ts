import {describe, expect, test} from 'vite-plus/test';

import {createControls} from '#/sandbox/controls.ts';
import {createControlSession} from '#/sandbox/controlSession.ts';
import type {StateSignal} from '#/sandbox/signals.ts';
import {findUnheldControl, MAX_OPTIONS, MAX_TEXT_LINES} from '#/schemas/controls.ts';
import {MAX_CONTROLS, MAX_CONTROL_LABEL_LENGTH} from '#/schemas/limits.ts';

/*
 * Types.
 */

type Run = {
  readonly session: ReturnType<typeof createControlSession>;
  readonly controls: ReturnType<typeof createControls>;
};

/*
 * Tests.
 */

describe('createControls', () => {
  test('protects array-valued controls while their setters keep working', () => {
    const value = startRun().controls.multiselect({options: ['a', 'b', 'c'], value: ['a']});
    expect(() => {
      (value.get() as string[]).push('b');
    }).toThrow(TypeError);
    value.set(['b', 'c']);
    expect(value.get()).toEqual(['b', 'c']);
    expect(() => {
      (value.get() as string[])[0] = 'a';
    }).toThrow(TypeError);
  });

  test.each([
    [
      (run: Run) => run.controls.slider({min: 0, max: 10, value: 11}),
      "slider's value, 11, is outside its range, 0 to 10."
    ],
    [(run: Run) => run.controls.slider({min: 0, max: 10, value: [8, 2]}), "slider's pair goes low then high"],
    [
      (run: Run) => run.controls.choice({options: ['a', 'b'], value: 'c'}),
      'choice\'s value, "c", isn\'t one of its options'
    ],
    [
      (run: Run) => run.controls.choice({options: [1, 2, 3] as never, value: 1 as never}),
      "choice's option must be text, and it is 1."
    ],
    [
      (run: Run) => run.controls.date({value: '2026-10-29', max: '2026-10-01'}),
      "date's value, 2026-10-29, is after its max, 2026-10-01."
    ],
    [
      (run: Run) => run.controls.text({value: '', lines: MAX_TEXT_LINES + 1}),
      `text's lines must be a whole number from 1 to ${MAX_TEXT_LINES}`
    ],
    [
      (run: Run) => run.controls.toggle({value: true, label: 'x'.repeat(MAX_CONTROL_LABEL_LENGTH + 1)}),
      `toggle's label holds at most ${MAX_CONTROL_LABEL_LENGTH} characters.`
    ],
    [
      (run: Run) =>
        run.controls.choice({
          options: Array.from({length: MAX_OPTIONS + 1}, (_, index) => `${index}`),
          value: '0'
        }),
      `choice offers at most ${MAX_OPTIONS} options`
    ],
    [
      (run: Run) => run.controls.choice({options: [{value: 'a', label: 'A', icon: 'rocket'}], value: 'a'}),
      'choice\'s icon "rocket" isn\'t one Typerion draws'
    ]
  ])(
    'says what is wrong with a control its options can not make, or the host can not draw',
    (make, message) => {
      expect(() => make(startRun())).toThrow(message);
    }
  );

  test('gives a multiselect its picks in the options order', () => {
    expect(
      startRun()
        .controls.multiselect({options: ['a', 'b', 'c'], value: ['c', 'a']})
        .get()
    ).toEqual(['a', 'c']);
  });

  test("keeps a date a cell sets as the day the reader's calendar shows, at midnight UTC", () => {
    const day = startRun().controls.date({value: '2026-10-28'}) as StateSignal<Date>;

    day.set(new Date(2026, 9, 29));

    expect(day.get()).toEqual(new Date('2026-10-29'));
  });

  test('keeps a value code sets to the range and step the host draws', () => {
    const {controls} = startRun();
    const level = controls.slider({min: 0, max: 10, step: 5, value: 5}) as StateSignal<number>;
    const day = controls.date({value: '2026-01-10', max: '2026-01-31'}) as StateSignal<Date>;

    level.set(3.3);
    day.set(new Date('2026-05-05'));

    expect([level.get(), day.get()]).toEqual([5, new Date('2026-01-31')]);
  });

  test("describes a datetime's default at a time its zone skips as the clock its value shows", () => {
    const run = startRun();
    run.controls.datetime({value: '2026-03-08T02:30', timeZone: 'America/New_York'});

    const [described] = run.session.finish({});

    expect(described).toMatchObject({value: '2026-03-08T03:30', defaultValue: '2026-03-08T03:30'});
    expect(findUnheldControl(run.session.finish({}))).toBeUndefined();
  });

  test("refuses a datetime zone that is an offset, which no reader's calendar names", () => {
    expect(() => startRun().controls.datetime({value: '2026-03-08T02:30', timeZone: '+05:00'})).toThrow(
      "datetime's timeZone, +05:00, isn't a zone such as 'Europe/London'."
    );
  });

  test('stops a cell that makes more controls than the host draws', () => {
    const {controls} = startRun();
    for (let index = 0; index < MAX_CONTROLS; index += 1) {
      controls.toggle({value: false});
    }

    expect(() => controls.toggle({value: false})).toThrow(`A cell makes at most ${MAX_CONTROLS} controls.`);
  });
});

/*
 * Helpers.
 */

function startRun(): Run {
  const session = createControlSession('knobs', []);
  return {session, controls: createControls(session.placer)};
}
