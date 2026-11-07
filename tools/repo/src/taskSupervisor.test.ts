import {expect, test} from 'vitest';

import {createTaskSupervisor} from '#/taskSupervisor.ts';
import type {SupervisorDeps} from '#/taskSupervisor.ts';

/*
 * Types.
 */

type FakeGroup = {
  readonly pid: number;
  readonly exited: Promise<number>;
  readonly end: (code: number) => void;
};

/*
 * Tests.
 */

test('a first signal reaches every group, and a second kills them all and leaves at once', () => {
  const {deps, signals, exits} = createDeps();
  const supervisor = createTaskSupervisor(deps);
  supervisor.start(['leaves'], {});
  supervisor.start(['root'], {});
  supervisor.onSignal('SIGINT');
  expect(signals).toEqual([
    [1, 'SIGINT'],
    [2, 'SIGINT']
  ]);
  expect(exits).toEqual([]);
  supervisor.onSignal('SIGINT');
  expect(signals.slice(2)).toEqual([
    [1, 'SIGKILL'],
    [2, 'SIGKILL']
  ]);
  expect(exits).toEqual([137]);
});

test('when one group exits, the rest are stopped, and the first exit code is the answer', async () => {
  const {deps, signals, groups} = createDeps();
  const supervisor = createTaskSupervisor(deps);
  supervisor.start(['leaves'], {});
  supervisor.start(['root'], {});
  const answer = supervisor.waitForFirstExit();
  groups[1]?.end(3);
  await Promise.resolve();
  groups[0]?.end(0);
  expect(await answer).toBe(3);
  expect(signals).toEqual([
    [1, 'SIGTERM'],
    [2, 'SIGTERM']
  ]);
});

/*
 * Helpers.
 */

function createDeps(): {
  readonly deps: SupervisorDeps;
  readonly signals: [number, string][];
  readonly exits: number[];
  readonly groups: FakeGroup[];
} {
  const signals: [number, string][] = [];
  const exits: number[] = [];
  const groups: FakeGroup[] = [];
  const deps: SupervisorDeps = {
    spawn: () => {
      const ending = Promise.withResolvers<number>();
      const group = {pid: groups.length + 1, exited: ending.promise, end: ending.resolve};
      groups.push(group);
      return group;
    },
    signalGroup: (pid, signal) => signals.push([pid, signal]),
    exit: code => exits.push(code)
  };
  return {deps, signals, exits, groups};
}
