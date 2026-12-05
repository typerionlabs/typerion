import {createContext, useContext, useEffect, useRef, useState} from 'react';
import type {ChangeEvent, KeyboardEvent} from 'react';

/*
 * Types.
 */

/** The drafts open on one draft page. While any is held, a newer saved version waits to install. */
export type DraftHolds = {
  /** Takes a hold, and answers how to release it. Releasing twice releases once. */
  readonly take: () => () => void;
  readonly count: () => number;
};

/** What a key does to an open draft, and which of the field's own keys it was. */
export type DraftKey<Via extends string> = {readonly end: 'commit' | 'cancel'; readonly via: Via};

/** Whether a commit closed the field, or the field refused the draft and stays open on it. */
export type DraftCommit = 'closed' | 'open';

/*
 * Constants.
 */

export const DraftHoldsContext = createContext<DraftHolds | undefined>(undefined);

/*
 * Hooks.
 */

/**
 * A field that holds notebook text until it's committed keeps it here, so a newer saved version never
 * installs under it. Leaving the field commits, and the field reads its own keys as a commit or a cancel.
 * Outside a draft page there are no holds, and the field works the same.
 * @sideEffect Holds the draft page's follow back while the draft is open.
 */
export function useDraftText<
  Field extends HTMLInputElement | HTMLTextAreaElement,
  Via extends string
>(field: {
  readonly initial: string;
  /** The draft that typing `typed` makes, such as a name kept to the characters it can hold. */
  readonly change?: (typed: string) => string;
  readonly readKey: (event: KeyboardEvent<Field>) => DraftKey<Via> | undefined;
  readonly commit: (draft: string, via: Via | 'blur') => DraftCommit | Promise<DraftCommit>;
  readonly cancel: (via: Via) => void;
}): {
  readonly draft: string;
  readonly fieldProps: {
    readonly value: string;
    readonly onChange: (event: ChangeEvent<Field>) => void;
    readonly onKeyDown: (event: KeyboardEvent<Field>) => void;
    readonly onBlur: () => void;
  };
} {
  const holds = useContext(DraftHoldsContext);
  const [draft, setDraft] = useState(field.initial);
  // A commit or cancel moves focus, and the blur it causes must not commit again.
  const session = useRef<{isEnded: boolean; revision: number; release: (() => void) | undefined}>({
    isEnded: false,
    revision: 0,
    release: undefined
  });
  useEffect(() => {
    const current = session.current;
    if (holds === undefined || current.isEnded) {
      return;
    }
    const release = holds.take();
    current.release = release;
    return () => {
      release();
      current.release = undefined;
    };
  }, [holds]);
  const end = (): void => {
    session.current.isEnded = true;
    session.current.revision += 1;
    session.current.release?.();
    session.current.release = undefined;
  };
  const commit = (via: Via | 'blur'): void => {
    if (session.current.isEnded) {
      return;
    }
    session.current.isEnded = true;
    const revision = ++session.current.revision;
    const settle = (result: DraftCommit): void => {
      if (session.current.revision !== revision) {
        return;
      }
      if (result === 'open') {
        session.current.isEnded = false;
        return;
      }
      end();
    };
    const result = field.commit(draft, via);
    if (typeof result === 'string') {
      settle(result);
    } else {
      void result.then(settle);
    }
  };
  const change = field.change ?? keepTyped;
  return {
    draft,
    fieldProps: {
      value: draft,
      onChange: event => setDraft(change(event.currentTarget.value)),
      onKeyDown: event => {
        const key = field.readKey(event);
        if (key === undefined) {
          return;
        }
        event.preventDefault();
        if (key.end === 'cancel') {
          end();
          field.cancel(key.via);
          return;
        }
        commit(key.via);
      },
      onBlur: () => {
        if (!session.current.isEnded) {
          commit('blur');
        }
      }
    }
  };
}

/*
 * Helpers.
 */

/** @sideEffect The returned holds count the drafts open on one page. */
export function createDraftHolds(): DraftHolds {
  const held = new Set<symbol>();
  return {
    take: () => {
      const hold = Symbol('draft');
      held.add(hold);
      return () => {
        held.delete(hold);
      };
    },
    count: () => held.size
  };
}

function keepTyped(typed: string): string {
  return typed;
}
