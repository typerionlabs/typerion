import {describe, expect, it} from 'vite-plus/test';

import {checkEndsRun, toRunEvent} from '#/runEvents.ts';

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';

/*
 * Tests.
 */

describe('toRunEvent', () => {
  it('keeps a finished cell’s previews and the kind of figure it shows, not the figure', () => {
    expect(
      toRunEvent({
        channel: CHANNEL,
        type: 'cell-finished',
        runId: 1,
        name: 'chart',
        durationMs: 3,
        exports: [{name: 'spec', preview: '{…}'}],
        controls: [],
        display: {kind: 'svg', markup: '<svg></svg>'}
      })
    ).toEqual({
      type: 'cell-finished',
      name: 'chart',
      durationMs: 3,
      exports: [{name: 'spec', preview: '{…}'}],
      display: 'svg'
    });
  });

  it('keeps a failed cell’s error and an uncaught one', () => {
    expect(
      toRunEvent({channel: CHANNEL, type: 'cell-failed', runId: 1, name: 'a', durationMs: 1, error: 'Boom'})
    ).toEqual({type: 'cell-failed', name: 'a', durationMs: 1, error: 'Boom', package: null});
    expect(toRunEvent({channel: CHANNEL, type: 'uncaught', error: 'Late'})).toEqual({
      type: 'uncaught',
      error: 'Late'
    });
  });

  it('words a runtime that cannot read its host as a broken install, whatever the page would say', () => {
    const unreadable = {
      channel: CHANNEL,
      type: 'uncaught',
      error: 'Reload the page.',
      cause: 'unreadable-host-message'
    } as const;

    expect(toRunEvent(unreadable)).toEqual({
      type: 'uncaught',
      error: expect.stringContaining('Reinstall `@typerionlabs/run`')
    });
  });

  it('keeps the package a failed cell is missing, and not whether a fresh runtime could reload it', () => {
    const failed = {
      channel: CHANNEL,
      type: 'cell-failed',
      runId: 1,
      name: 'a',
      durationMs: 1,
      error: 'Boom'
    } as const;
    expect(
      toRunEvent({...failed, cause: 'package-load', package: {ecosystem: 'npm', name: 'left-pad'}})
    ).toStrictEqual({
      type: 'cell-failed',
      name: 'a',
      durationMs: 1,
      error: 'Boom',
      package: {ecosystem: 'npm', name: 'left-pad'}
    });
    expect(toRunEvent({...failed, cause: 'package-load'})).toStrictEqual({
      type: 'cell-failed',
      name: 'a',
      durationMs: 1,
      error: 'Boom',
      package: null
    });
  });

  it('reports nothing for a message about the run’s machinery', () => {
    expect(toRunEvent({channel: CHANNEL, type: 'cell-started', runId: 1, name: 'a'})).toBeUndefined();
  });
});

describe('checkEndsRun', () => {
  it('ends a run at its own finish, or when the runtime cannot read it, and at no other uncaught', () => {
    const finished = {channel: CHANNEL, type: 'run-finished', runId: 2} as const;
    const uncaught = {channel: CHANNEL, type: 'uncaught', error: 'Late'} as const;

    expect(checkEndsRun(finished, 2)).toBe(true);
    expect(checkEndsRun(finished, 3)).toBe(false);
    expect(checkEndsRun({...uncaught, cause: 'unreadable-host-message'}, undefined)).toBe(true);
    expect(checkEndsRun(uncaught, 2)).toBe(false);
  });
});
