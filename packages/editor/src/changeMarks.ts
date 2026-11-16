/*
 * The cells a version saved elsewhere changed, such as an agent's, each saying who changed it for a short
 * while after it lands, and said once to a screen reader, which can't see the marks.
 */

import {announce} from '@typerionlabs/ui';
import {useEffect, useState} from 'react';

import {cellsMarked, changeMarkExpired} from '#/state/cells.ts';
import type {EditorDispatch} from '#/state/store.ts';
import type {ChangeAuthor} from '#/types/host.ts';

/*
 * Types.
 */

export type ChangeMarker = {
  /** @sideEffect Marks `names`, announces them, and unmarks them after `CHANGE_MARK_MS`. */
  readonly mark: (names: readonly string[], by: ChangeAuthor) => void;
  /** @sideEffect Cancels every expiry still waiting, for a notebook that's closing. */
  readonly stop: () => void;
};

/*
 * Constants.
 */

/** How long a changed cell says who changed it: long enough to notice from across the page. */
export const CHANGE_MARK_MS = 30_000;

/** Who a change is credited to when its author gave no name. */
const UNNAMED_AUTHOR = 'an app';

/**
 * A marker for one open notebook, whose expiries end with it.
 * @sideEffect Cancels the marker's expiries when the component unmounts.
 */
export function useChangeMarker(dispatch: EditorDispatch): ChangeMarker {
  const [marker] = useState(() => createChangeMarker(dispatch));
  useEffect(() => () => marker.stop(), [marker]);
  return marker;
}

/*
 * Helpers.
 */

/** @sideEffect The returned marker dispatches marks and sets their expiries. */
export function createChangeMarker(dispatch: EditorDispatch): ChangeMarker {
  const state = {count: 0, timers: new Set<ReturnType<typeof setTimeout>>()};
  return {
    mark: (names, by) => {
      if (names.length === 0) {
        return;
      }
      state.count += 1;
      const id = state.count;
      dispatch(cellsMarked({names, mark: {name: by.name, id}}));
      announce(computeChangeAnnouncement(names, by));
      const timer = setTimeout(() => {
        state.timers.delete(timer);
        dispatch(changeMarkExpired(id));
      }, CHANGE_MARK_MS);
      state.timers.add(timer);
    },
    stop: () => {
      for (const timer of state.timers) {
        clearTimeout(timer);
      }
      state.timers.clear();
    }
  };
}

/** The mark's words in a cell's header: who changed it, or an app that gave no name. */
export function computeChangeMarkName(name: string | undefined): string {
  return name ?? UNNAMED_AUTHOR;
}

/** What a screen reader hears of one install's marks, such as "Milo changed cells a and b". */
export function computeChangeAnnouncement(names: readonly string[], by: ChangeAuthor): string {
  const cells = names.length === 1 ? `cell ${names[0]}` : `cells ${formatList(names)}`;
  const author = by.name ?? 'An app';
  return `${author} changed ${cells}`;
}

/** `a`, `a and b`, or `a, b and c`. */
function formatList(items: readonly string[]): string {
  return items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}
