import type {CellSourceView} from '#/types/source.ts';

/*
 * Types.
 */

export type HistoryDirection = 'undo' | 'redo';

export type EditHistoryMember = {
  readonly kind: 'editor' | 'external';
  /** Prepares without changing anything, or refuses when a newer edit must be undone first. */
  readonly prepare: (direction: HistoryDirection) => (() => void) | undefined;
};

export type EditHistoryGroup = {
  readonly join: (member: EditHistoryMember) => void;
  readonly prepare: (origin: EditHistoryMember | undefined, direction: HistoryDirection) => boolean;
  readonly restore: () => void;
  readonly replay: (direction: HistoryDirection) => boolean;
  readonly readStatus: () => 'applied' | 'undone';
};

/*
 * Constants.
 */

const RENAME_HISTORY_LIMIT = 100;

/*
 * Helpers.
 */

/** Links cell histories only while every participant can restore the same operation.
 * @sideEffect The returned group coordinates its members' history transactions.
 */
export function createEditHistoryGroup(): EditHistoryGroup {
  const members = new Set<EditHistoryMember>();
  const state: {
    isPreparing: boolean;
    isRestoring: boolean;
    pending: readonly (() => void)[];
    direction: HistoryDirection | undefined;
    status: 'applied' | 'undone';
  } = {isPreparing: false, isRestoring: false, pending: [], direction: undefined, status: 'applied'};
  const group: EditHistoryGroup = {
    join: member => {
      members.add(member);
    },
    prepare: (origin, direction) => {
      if (state.isPreparing || state.isRestoring) {
        return true;
      }
      if ((direction === 'undo') !== (state.status === 'applied')) {
        return false;
      }
      state.isPreparing = true;
      try {
        const prepared = [...members]
          .filter(member => member !== origin)
          .toSorted((left, right) => Number(left.kind === 'external') - Number(right.kind === 'external'))
          .map(member => member.prepare(direction));
        if (prepared.some(commit => commit === undefined)) {
          state.pending = [];
          return false;
        }
        state.pending = prepared.filter(commit => commit !== undefined);
        state.direction = direction;
        return true;
      } finally {
        state.isPreparing = false;
      }
    },
    restore: () => {
      if (state.isRestoring || state.direction === undefined) {
        return;
      }
      state.isRestoring = true;
      const pending = state.pending;
      const direction = state.direction;
      state.direction = undefined;
      state.pending = [];
      try {
        for (const commit of pending) {
          commit();
        }
        state.status = direction === 'undo' ? 'undone' : 'applied';
      } finally {
        state.isRestoring = false;
      }
    },
    replay: direction => {
      if (!group.prepare(undefined, direction)) {
        return false;
      }
      group.restore();
      return true;
    },
    readStatus: () => state.status
  };
  return group;
}

/** @sideEffect Retains the cell heading's reachable rename entries. */
export function rememberEditHistory(
  histories: Map<string, readonly EditHistoryGroup[]>,
  cellId: string,
  group: EditHistoryGroup | undefined
): void {
  if (group === undefined) {
    return;
  }
  const previous = histories.get(cellId) ?? [];
  if (previous.at(-1) === group) {
    return;
  }
  histories.set(
    cellId,
    [...previous.filter(entry => entry.readStatus() === 'applied'), group].slice(-RENAME_HISTORY_LIMIT)
  );
}

/** @sideEffect Adds pending rename markers when a source editor first mounts. */
export function attachEditHistories(
  pending: Map<string, readonly EditHistoryGroup[]>,
  cellId: string,
  view: CellSourceView | undefined
): void {
  if (view === undefined) {
    return;
  }
  const histories = pending.get(cellId) ?? [];
  pending.delete(cellId);
  for (const history of histories) {
    view.applyEdits([], history);
  }
}

/** @sideEffect Gives an unmounted source the same atomic history as its mounted readers. */
export function joinDeferredHistory(
  group: EditHistoryGroup,
  source: {
    readonly before: string;
    readonly after: string;
    readonly read: () => string | undefined;
    readonly write: (next: string) => void;
  }
): void {
  group.join({
    kind: 'external',
    prepare: direction => {
      const expected = direction === 'undo' ? source.after : source.before;
      if (source.read() !== expected) {
        return undefined;
      }
      return () => source.write(direction === 'undo' ? source.before : source.after);
    }
  });
}
