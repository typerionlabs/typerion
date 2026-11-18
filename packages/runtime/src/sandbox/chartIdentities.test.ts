import {expect, test} from 'vite-plus/test';

import {createChartIdentities, writeChartText} from '#/sandbox/chartIdentities.ts';
import type {ChartIdentityLife} from '#/sandbox/chartIdentities.ts';

/*
 * Constants.
 */

const OPTIONS = {pick: 'points', label: 'Countries'} as const;

/*
 * Tests.
 */

test('a reactive rerun that draws the same rows keeps the binding, and changed rows bind afresh', () => {
  const identities = createCounted();
  const first = read(identities, [{country: 'Mexico'}], 'reactive-reruns');
  identities.start('world', 'reactive');
  expect(read(identities, [{country: 'Mexico'}], 'reactive-reruns')).toBe(first);
  identities.start('world', 'reactive');
  expect(read(identities, [{country: 'Chile'}], 'reactive-reruns')).not.toBe(first);
});

test('a run the reader asks for retires a native binding, and keeps one that lasts every run', () => {
  const identities = createCounted();
  const native = read(identities, [{country: 'Mexico'}], 'reactive-reruns');
  identities.start('world', 'other');
  expect(read(identities, [{country: 'Mexico'}], 'reactive-reruns')).not.toBe(native);

  const authored = read(identities, 'spec', 'every-run');
  identities.start('world', 'other');
  expect(read(identities, 'spec', 'every-run')).toBe(authored);
});

test('chart text tells apart rows that JSON alone collapses or cannot write', () => {
  expect(writeChartText([{x: Number.NaN}])).not.toBe(writeChartText([{x: null}]));
  expect(writeChartText([{x: 1n}])).not.toBe(writeChartText([{x: 2n}]));
});

/*
 * Helpers.
 */

function createCounted() {
  const next = {value: 0};
  return createChartIdentities(() => {
    next.value += 1;
    return String(next.value);
  });
}

function read(
  identities: ReturnType<typeof createChartIdentities>,
  figure: unknown,
  life: ChartIdentityLife
): string {
  return identities.read('world', {
    figureText: writeChartText(figure),
    options: OPTIONS,
    generation: 1,
    life
  });
}
