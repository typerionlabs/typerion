import {describe, expect, test} from 'vite-plus/test';

import {createControls} from '#/sandbox/controls.ts';
import {createControlSession} from '#/sandbox/controlSession.ts';
import {effect} from '#/sandbox/signals.ts';
import type {ControlSnapshot, ControlValue} from '#/schemas/controls.ts';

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

describe('createControlSession', () => {
  test('approved default-change policy: resets to the new default instead of fitting a kept invalid value', () => {
    const first = startRun();
    first.controls.slider({min: 0, max: 10, value: 5});
    first.controls.choice({options: ['a', 'b', 'c'], value: 'a'});
    first.controls.date({value: '2026-10-01'});
    finishRun(first);
    first.session.setControl(0, 8);
    first.session.setControl(1, 'c');
    first.session.setControl(2, '2026-12-25');

    const second = startRun(first.session.keep());
    const slider = second.controls.slider({min: 0, max: 6, value: 2});
    const choice = second.controls.choice({options: ['a', 'b'], value: 'b'});
    const day = second.controls.date({value: '2026-10-01', max: '2026-11-30'});

    expect(slider.get()).toBe(2);
    expect(choice.get()).toBe('b');
    expect(day.get()).toEqual(new Date('2026-10-01'));
  });

  test('approved default-change policy: changing only the default resets, then reader moves survive reruns', () => {
    const first = startRun();
    first.controls.slider({label: 'Since', min: 1990, max: 2025, value: 2005});
    finishRun(first);
    first.session.setControl(0, 2010);
    const edited = startRun(first.session.keep());
    const since = edited.controls.slider({label: 'Since', min: 1990, max: 2025, value: 2020});
    expect(since.get()).toBe(2020);
    finishRun(edited);
    edited.session.setControl(0, 2022);
    const rerun = startRun(edited.session.keep());
    expect(rerun.controls.slider({label: 'Since', min: 1990, max: 2025, value: 2020}).get()).toBe(2022);
  });

  test('keeps valid choices and defaults when the author reorders or relabels options', () => {
    const first = startRun();
    first.controls.multiselect({options: ['a', 'b', 'c'], value: ['a', 'b']});
    first.controls.slider({min: 0, max: 10, value: 2});
    finishRun(first);
    first.session.setControl(0, ['a', 'c']);
    first.session.setControl(1, 5);
    const next = startRun(first.session.keep());
    expect(next.controls.multiselect({options: ['c', 'b', 'a'], value: ['b', 'a']}).get()).toEqual([
      'c',
      'a'
    ]);
    expect(next.controls.slider({min: 0, max: 6, value: 2, unit: 'km'}).get()).toBe(5);
  });

  test('resets an invalid multiselection as a whole instead of silently dropping missing options', () => {
    const first = startRun();
    first.controls.multiselect({options: ['a', 'b', 'c'], value: ['a']});
    finishRun(first);
    first.session.setControl(0, ['b', 'c']);
    const next = startRun(first.session.keep());
    expect(next.controls.multiselect({options: ['a', 'b'], value: ['a']}).get()).toEqual(['a']);
  });

  test('finds a control its author labeled by its label, wherever it moved', () => {
    const first = startRun();
    first.controls.toggle({value: false, label: 'Grid'});
    first.controls.slider({min: 0, max: 10, value: 5, label: 'Zoom'});
    finishRun(first);
    first.session.setControl(0, true);
    first.session.setControl(1, 9);

    const second = startRun(first.session.keep());
    const zoom = second.controls.slider({min: 0, max: 10, value: 5, label: 'Zoom'});
    const grid = second.controls.toggle({value: false, label: 'Grid'});

    expect([zoom.get(), grid.get()]).toEqual([9, true]);
  });

  test('gives each of two controls with one label its own kept value', () => {
    const first = startRun();
    first.controls.toggle({value: false, label: 'Show'});
    first.controls.toggle({value: false, label: 'Show'});
    finishRun(first);
    first.session.setControl(1, true);

    const second = startRun(first.session.keep());
    const shown = [
      second.controls.toggle({value: false, label: 'Show'}),
      second.controls.toggle({value: false, label: 'Show'})
    ];

    expect(shown.map(toggle => toggle.get())).toEqual([false, true]);
  });

  test('finds a control bound to an export by its name, once the body has run, wherever it moved', () => {
    const first = startRun();
    const low = first.controls.slider({min: 0, max: 10, value: 5});
    const high = first.controls.slider({min: 0, max: 10, value: 5});
    finishRun(first, {low, high});
    first.session.setControl(0, 2);
    first.session.setControl(1, 8);

    const second = startRun(first.session.keep());
    const movedHigh = second.controls.slider({min: 0, max: 10, value: 5});
    const movedLow = second.controls.slider({min: 0, max: 10, value: 5});
    finishRun(second, {high: movedHigh, low: movedLow});

    expect([movedHigh.get(), movedLow.get()]).toEqual([8, 2]);
  });

  test("refuses a move that doesn't fit its control, and keeps the value it had", () => {
    const {controls, session} = startRun();
    const slider = controls.slider({min: 0, max: 10, value: 5});
    session.endBody();
    session.finish({});

    expect(session.setControl(0, 'loud')).toBe(false);
    expect(slider.get()).toBe(5);
  });

  test('takes a move sent while the body runs by the control the host drew, wherever the new run puts it', () => {
    const first = startRun();
    first.controls.toggle({value: false, label: 'Grid'});
    first.controls.slider({min: 0, max: 10, value: 5, label: 'Zoom'});
    finishRun(first);

    const second = startRun(first.session.keep());
    second.session.setControl(1, 9);
    const zoom = second.controls.slider({min: 0, max: 10, value: 5, label: 'Zoom'});
    const grid = second.controls.toggle({value: false, label: 'Grid'});
    second.session.setControl(0, true);

    expect([zoom.get(), grid.get()]).toEqual([9, true]);
  });

  test('keeps previous control IDs while a closed body prepares its result', () => {
    const first = startRun();
    first.controls.slider({label: 'A', min: 0, max: 10, value: 1});
    first.controls.slider({label: 'B', min: 0, max: 10, value: 2});
    finishRun(first);

    const second = startRun(first.session.keep());
    const movedB = second.controls.slider({label: 'B', min: 0, max: 10, value: 2});
    const movedA = second.controls.slider({label: 'A', min: 0, max: 10, value: 1});
    second.session.endBody();
    expect(second.session.setControl(0, 8)).toBe(true);
    expect([movedA.get(), movedB.get()]).toEqual([8, 2]);

    finishRun(second);
    expect(second.session.setControl(0, 9)).toBe(true);
    expect([movedA.get(), movedB.get()]).toEqual([8, 9]);
  });

  test("starts a control from where the reader left it when a move sent meanwhile doesn't fit", () => {
    const first = startRun();
    first.controls.slider({min: 0, max: 10, value: 5});
    finishRun(first);
    first.session.setControl(0, 8);

    const second = startRun(first.session.keep());
    second.session.setControl(0, 'loud');

    expect(second.controls.slider({min: 0, max: 10, value: 5}).get()).toBe(8);
  });

  test('tells the host of a change code made, and never echoes the move the host sent', async () => {
    const {controls, session} = startRun();
    const choice = controls.choice({options: ['a', 'b', 'c'], value: 'a'});
    session.endBody();
    session.finish({});
    const changes: (readonly [number, ControlValue])[] = [];
    session.watch(effect, (controlId, value) => changes.push([controlId, value]));

    session.setControl(0, 'b');
    await settle();
    choice.set('c');
    await settle();

    expect(changes).toEqual([[0, 'c']]);
  });

  test("moves a playing clock on with the host's ticks, stops it at its end, and plays it again from the start", async () => {
    const {controls, session} = startRun();
    const clock = controls.play({duration: 1});
    session.endBody();
    session.finish({});
    const changes: ControlValue[] = [];
    session.watch(effect, (_controlId, value) => changes.push(value));

    session.tick(500);
    expect(clock.get()).toBe(0);
    session.setControl(0, {isPlaying: true});
    session.tick(500);
    expect(clock.get()).toBe(0.5);
    session.tick(800);
    await settle();
    expect([clock.get(), changes]).toEqual([1, [{isPlaying: false}]]);
    session.setControl(0, {isPlaying: true});

    expect(clock.get()).toBe(0);
  });

  test('tells the host a clock code stopped is back at its start', async () => {
    const {controls, session} = startRun();
    const clock = controls.play({autoplay: true});
    session.endBody();
    session.finish({});
    const changes: ControlValue[] = [];
    session.watch(effect, (_controlId, value) => changes.push(value));

    session.tick(500);
    clock.stop();
    await settle();

    expect(changes).toEqual([{isPlaying: false, seconds: 0}]);
  });

  test('uses the author default when a restored export now declares a different control kind', () => {
    const restored = startRun([{kind: 'toggle', id: 0, label: undefined, exportName: 'value', value: true}]);
    const value = restored.controls.slider({min: 0, max: 10, value: 3});
    finishRun(restored, {value});

    expect(value.get()).toBe(3);
  });

  test('keeps a deliberate body change after restoring the same control identity', () => {
    const run = startRun([{kind: 'text', id: 0, label: undefined, exportName: 'value', value: 'saved'}]);
    const value = run.controls.text({value: 'default'});
    expect(value.get()).toBe('saved');

    value.set('body change');
    finishRun(run, {value});

    expect(value.get()).toBe('body change');
  });

  test('reader-file: a second terminal acknowledgement preserves the consumed choice', async () => {
    const fileA = new File(['A'], 'a.txt', {type: 'text/plain'});
    const fileB = new File(['B'], 'b.txt', {type: 'text/plain'});
    const choiceA = {files: Object.freeze([fileA]), key: 'upload', revision: 1};
    const choiceB = {files: [fileB], key: choiceA.key, revision: choiceA.revision + 1};
    const baseline: ControlSnapshot = {
      kind: 'file',
      id: 0,
      label: undefined,
      exportName: 'upload',
      value: choiceA
    };
    const run = startRun([baseline]);
    const upload = run.controls.file();

    const consumed = upload.get();
    if (!(consumed instanceof File)) {
      throw new Error('The single-file input did not return its chosen file.');
    }
    expect(consumed).toBe(fileA);
    expect(await consumed.text()).toBe('A');

    expect(run.session.setControl(0, choiceB)).toBe(true);
    expect(upload.get()).toBe(fileB);
    finishRun(run, {upload});
    const current = [{...baseline, value: choiceB}];
    expect(run.session.keep()).toEqual(current);

    const firstAcknowledgement = run.session.acknowledge();
    expect(firstAcknowledgement).toEqual([baseline]);
    expect(run.session.keep()).toEqual(current);

    run.session.finish({});
    const secondAcknowledgement = run.session.acknowledge();
    expect(secondAcknowledgement).toEqual([baseline]);
    expect(run.session.keep()).toEqual(current);
  });

  test('reader-file: publication before native declarations retains a movable choice', () => {
    const original = {key: 'pending-choice', revision: 1, files: [new File(['A'], 'a.txt')]};
    const replacement = {...original, revision: 2, files: [new File(['B'], 'b.txt')]};
    const baseline: ControlSnapshot = {
      kind: 'file',
      id: 0,
      label: undefined,
      exportName: 'upload',
      value: original
    };
    const session = createControlSession('native', [baseline], 'native');
    session.endBody();
    expect(session.acknowledge()).toEqual([]);
    session.releaseBody();
    expect(session.keep()).toEqual([baseline]);
    expect(session.setControl(0, replacement)).toBe(true);
    expect(session.nativeStarts()).toEqual([{...baseline, value: replacement}]);
    session.releaseBody('disposed');
    expect(session.keep()).toEqual([]);
  });

  test("a failed native run's controls and values come from one set of records, never new controls with old values", () => {
    const kept: readonly ControlSnapshot[] = [
      {kind: 'slider', id: 0, label: undefined, exportName: 'speed', value: 7}
    ];
    const pending = createControlSession('guard', kept, 'native');
    pending.endBody();
    expect(pending.describeKept()).toBeUndefined();
    // Calls out of order are refused partway, which leaves the body's controls not admitted.
    expect(() => pending.acceptNative([], [{kind: 'toggle', id: 1, options: {value: true}}])).toThrow();
    expect(pending.describeKept()).toBeUndefined();

    const accepted = createControlSession('guard', kept, 'native');
    accepted.endBody();
    accepted.acceptNative([], [{kind: 'toggle', id: 0, options: {value: true}}]);
    const shown = accepted.describeKept();

    expect(shown?.controls.map(control => [control.id, control.kind])).toEqual([[0, 'toggle']]);
    expect(shown?.controlState.map(snapshot => [snapshot.id, snapshot.kind, snapshot.value])).toEqual([
      [0, 'toggle', true]
    ]);
  });

  test("a failed native run's kept controls follow a reader's move", () => {
    const session = createControlSession('guard', [], 'native');
    session.endBody();
    session.acceptNative([], [{kind: 'slider', id: 0, options: {min: 0, max: 10, value: 4}}]);

    expect(session.setControl(0, 3)).toBe(true);
    expect(session.describeKept()?.controlState.map(snapshot => snapshot.value)).toEqual([3]);
  });

  test('refuses a control made after its cell finished', () => {
    const {controls, session} = startRun();
    session.endBody();

    expect(() => controls.toggle({value: true})).toThrow();
  });
});

/*
 * Helpers.
 */

function startRun(kept: readonly ControlSnapshot[] = []): Run {
  const session = createControlSession('knobs', kept);
  return {session, controls: createControls(session.placer)};
}

/** @sideEffect Ends the run's body, and settles its controls by `namespace`'s exports. */
function finishRun(run: Run, namespace: Readonly<Record<string, unknown>> = {}): void {
  run.session.endBody();
  run.session.finish(namespace);
}

/** Lets queued effects run. */
async function settle(): Promise<void> {
  await Promise.resolve();
}
