import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {computeFollowAuthor, createDraftFollow, FOLLOW_QUIET_MS} from '#/draftFollow.ts';
import type {FollowOutcome} from '#/draftFollow.ts';
import type {ChangeAuthor, NotebookChange} from '#/types/host.ts';

/*
 * Constants.
 */

const NOTEBOOK_ID = 'notebook';
const BY_AGENT = {name: 'Milo’s agent'};

/** The version a follow of a missed change reads, which the notice itself never named. */
const MISSED_VERSION = 'v9';

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a change by someone else follows once the notices have gone quiet', async () => {
  const draft = createDraft();
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS - 1);
  expect(draft.followed).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(draft.followed).toEqual(['v2']);
});

test('a follow is handed the newest notice, with the author that came with it', async () => {
  const draft = createDraft();
  draft.follow.hear(change('v2'));
  draft.follow.hear(change('v3', {name: 'Another agent'}));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(draft.handed).toEqual([change('v3', {name: 'Another agent'})]);
});

test('a follow credits the notice’s author only when it read the version the notice named', () => {
  expect(computeFollowAuthor(change('v2'), 'v2')).toEqual(BY_AGENT);
  expect(computeFollowAuthor(change('v2'), 'v3')).toBeUndefined();
});

test('the person’s own change, another notebook’s, or the version shown, follows nothing', async () => {
  const draft = createDraft();
  draft.follow.hear(undefined);
  draft.follow.hear({notebookId: NOTEBOOK_ID, version: 'v2'});
  draft.follow.hear({notebookId: 'another', version: 'v2', by: BY_AGENT});
  draft.follow.hear(change('v1'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  expect(draft.followed).toEqual([]);
});

test('a change the store may have missed follows once, credits no one, and another notebook’s follows nothing', async () => {
  const draft = createDraft();
  draft.follow.hear({notebookId: 'another', isMissed: true});
  draft.follow.hear({notebookId: NOTEBOOK_ID, isMissed: true});
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);

  expect(draft.followed).toEqual([MISSED_VERSION]);
  expect(draft.handed).toEqual([{notebookId: NOTEBOOK_ID, isMissed: true}]);
  expect(computeFollowAuthor({notebookId: NOTEBOOK_ID, isMissed: true}, MISSED_VERSION)).toBeUndefined();
});

test('a missed change during a follow re-reads once that follow ends, since it may have read too early', async () => {
  const draft = createDraft({isSlow: true});
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  draft.follow.hear({notebookId: NOTEBOOK_ID, isMissed: true});
  draft.finishFollow('v2');
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  draft.finishFollow('v3');
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);

  expect(draft.followed).toEqual(['v2', 'v3']);
  expect(draft.handed.at(-1)).toEqual({notebookId: NOTEBOOK_ID, isMissed: true});
});

test('a burst of notices is one follow, to the newest', async () => {
  const draft = createDraft();
  for (const version of ['v2', 'v3', 'v4']) {
    draft.follow.hear(change(version));
    await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS / 2);
  }
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(draft.followed).toEqual(['v4']);
});

test('a notice during a follow is one more follow after it, and none when the follow already took it', async () => {
  const draft = createDraft({isSlow: true});
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  draft.follow.hear(change('v3'));
  draft.follow.hear(change('v4'));
  draft.finishFollow('v2');
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  draft.finishFollow('v4');
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(draft.followed).toEqual(['v2', 'v4']);
  const caughtUp = createDraft({isSlow: true});
  caughtUp.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  caughtUp.follow.hear(change('v3'));
  // The re-read found the newest already, so nothing is left to follow.
  caughtUp.finishFollow('v3');
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  expect(caughtUp.followed).toEqual(['v3']);
});

test('a hidden tab follows nothing, then follows once, to the newest, when it’s seen', async () => {
  const draft = createDraft({isVisible: false});
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  draft.follow.hear(change('v3'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  expect(draft.followed).toEqual([]);
  draft.becomeVisible();
  draft.becomeVisible();
  await vi.advanceTimersByTimeAsync(0);
  expect(draft.followed).toEqual(['v3']);
});

test('a busy editor with nothing unsaved follows once it’s at rest, so the notice isn’t lost', async () => {
  const draft = createDraft({isSettled: false});
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 3);
  expect(draft.followed).toEqual([]);
  draft.settle();
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(draft.followed).toEqual(['v2']);
});

test('a follow that gave way to an open field follows once that field is closed', async () => {
  const draft = createDraft();
  draft.giveWayNext();
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(draft.countAttempts()).toBe(1);
  expect(draft.followed).toEqual([]);

  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 3);
  expect(draft.countAttempts()).toBe(1);
  draft.settle();
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(draft.followed).toEqual(['v2']);
  expect(draft.countAttempts()).toBe(2);
});

test('a field closed and opened again within the quiet still ends with one install, once it stays closed', async () => {
  const draft = createDraft();
  draft.giveWayNext();
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);

  draft.settle();
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS / 2);
  draft.unsettle();
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  draft.settle();
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 3);

  expect(draft.followed).toEqual(['v2']);
  expect(draft.countAttempts()).toBe(2);
});

test('a notice before any editor opens waits, with no timer, and follows when one opens', async () => {
  const draft = createDraft({isOpen: false});
  draft.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  expect(vi.getTimerCount()).toBe(0);
  expect(draft.followed).toEqual([]);
  draft.open();
  await vi.advanceTimersByTimeAsync(0);
  expect(draft.followed).toEqual(['v2']);
});

test('typing while a follow waits drops it, and an editor with unsaved text never follows', async () => {
  const typed = createDraft();
  typed.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS / 2);
  typed.follow.cancel();
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  expect(typed.followed).toEqual([]);
  const unsaved = createDraft({isSettled: false, hasUnsavedText: true});
  unsaved.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  expect(unsaved.followed).toEqual([]);
});

test('a closed editor follows nothing and stops listening for the tab', async () => {
  const draft = createDraft();
  draft.follow.hear(change('v2'));
  draft.follow.stop();
  draft.follow.hear(change('v3'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 2);
  expect(draft.followed).toEqual([]);
  expect(draft.readIsListening()).toBe(false);
  const closing = createDraft({isSlow: true});
  closing.follow.hear(change('v2'));
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
  closing.follow.stop();
  closing.finishFollow('v2');
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(0);
});

/*
 * Helpers.
 */

function change(version: string, by: ChangeAuthor = BY_AGENT): NotebookChange {
  return {notebookId: NOTEBOOK_ID, version, by};
}

/**
 * A draft at `v1` that records each follow. A follow reads the newest version heard, or, when it's slow,
 * the version the test finishes it with.
 */
function createDraft(
  options: {
    readonly isVisible?: boolean;
    readonly isSettled?: boolean;
    readonly hasUnsavedText?: boolean;
    readonly isOpen?: boolean;
    readonly isSlow?: boolean;
  } = {}
) {
  const shown = {
    version: 'v1',
    isVisible: options.isVisible ?? true,
    isSettled: options.isSettled ?? true,
    isOpen: options.isOpen ?? true
  };
  const followed: string[] = [];
  const handed: NotebookChange[] = [];
  const attempts = {count: 0, givesWay: false};
  const listeners = new Set<() => void>();
  const finishing: ((version: string) => void)[] = [];
  const follow = createDraftFollow({
    notebookId: NOTEBOOK_ID,
    readVersion: () => shown.version,
    checkIsOpen: () => shown.isOpen,
    checkIsSettled: () => shown.isSettled,
    checkHasUnsavedText: () => options.hasUnsavedText ?? false,
    checkIsVisible: () => shown.isVisible,
    listenForVisible: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    follow: heard =>
      new Promise<FollowOutcome>(resolve => {
        attempts.count += 1;
        handed.push(heard);
        // A field opened while the follow reads holds a draft, which the follow gives way to.
        if (attempts.givesWay) {
          attempts.givesWay = false;
          shown.isSettled = false;
          resolve('gave-way');
          return;
        }
        const install = (version: string): void => {
          followed.push(version);
          shown.version = version;
          resolve('followed');
        };
        if (options.isSlow === true) {
          finishing.push(install);
          return;
        }
        install('isMissed' in heard ? MISSED_VERSION : heard.version);
      })
  });
  return {
    follow,
    followed,
    handed,
    finishFollow: (version: string) => finishing.shift()?.(version),
    settle: () => {
      shown.isSettled = true;
    },
    unsettle: () => {
      shown.isSettled = false;
    },
    /** The next follow meets a field opened as it reads, and gives way. */
    giveWayNext: () => {
      attempts.givesWay = true;
    },
    countAttempts: () => attempts.count,
    open: () => {
      shown.isOpen = true;
      follow.resume();
    },
    becomeVisible: () => {
      shown.isVisible = true;
      for (const listener of listeners) {
        listener();
      }
    },
    readIsListening: () => listeners.size > 0
  };
}
