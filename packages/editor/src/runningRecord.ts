import * as v from 'valibot';

/*
 * Types.
 */

export type RecordStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export type TabLocks = {
  readonly request: (name: string, callback: () => Promise<unknown>) => Promise<unknown>;
  readonly query: () => Promise<{readonly held?: readonly {readonly name?: string}[]}>;
};

export type RunningRecord = {
  readonly start: (cellName: string) => void;
  readonly end: (cellName: string) => void;
  readonly leave: () => void;
  readonly hold: (cellNames: readonly string[]) => void;
  readonly forget: (cellNames: readonly string[]) => void;
  readonly takeFrozenCells: () => Promise<readonly string[]>;
};

/*
 * Constants.
 */

const KEY_PREFIX = 'typerion:running:';
const RENEW_MS = 2000;
const STALE_MS = 3 * RENEW_MS;

const TAB_ID_BYTES = 16;
export const FROZEN_NOTICE = "Its last run never finished, so it didn't run.";
export const LOST_NOTICE =
  'This cell ran out of memory or stopped answering, so the page restarted without it.';

/*
 * Schemas.
 */

const recordSchema = v.strictObject({
  cells: v.array(v.string()),
  stamp: v.pipe(v.number(), v.finite(), v.minValue(0))
});

/**
 * Keeps unfinished runs per notebook and tab. A released tab lock, or a stale stamp where locks are
 * unreadable, makes a record available to the next visit, once. Refused storage leaves runs unprotected
 * rather than stopping them.
 * @sideEffect Reads and writes storage, holds a tab lock, and renews active runs on a timer.
 */
export function createRunningRecord(
  path: string,
  storage: RecordStorage | undefined,
  locks: TabLocks | undefined,
  now = Date.now
): RunningRecord {
  const prefix = `${KEY_PREFIX}${encodeURIComponent(path)}:`;
  const tabId = Array.from(crypto.getRandomValues(new Uint8Array(TAB_ID_BYTES)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  const tabKey = `${prefix}${tabId}`;
  const heldKey = `${tabKey}:held`;
  const running = new Set<string>();
  const held = new Set<string>();
  const renewal: {timer: number | undefined} = {timer: undefined};
  // The browser releases this lock even when the tab cannot run its departure handlers.
  void locks?.request(tabKey, () => new Promise<never>(() => {})).catch(() => undefined);

  const write = (key: string, cells: readonly string[], stamp: number): void => {
    try {
      if (cells.length === 0) {
        storage?.removeItem(key);
      } else {
        storage?.setItem(key, JSON.stringify({cells, stamp}));
      }
    } catch {
      // Full or refused storage cannot prevent a notebook from running.
    }
  };
  const stopRenewal = (): void => {
    window.clearInterval(renewal.timer);
    renewal.timer = undefined;
  };
  return {
    start: cellName => {
      running.add(cellName);
      write(tabKey, [...running], now());
      renewal.timer ??= window.setInterval(() => write(tabKey, [...running], now()), RENEW_MS);
    },
    end: cellName => {
      if (!running.delete(cellName)) {
        return;
      }
      write(tabKey, [...running], now());
      if (running.size === 0) {
        stopRenewal();
      }
    },
    // A page that leaves ends its own runs, so only a tab that dies without leaving keeps a record.
    leave: () => {
      running.clear();
      stopRenewal();
      write(tabKey, [], 0);
    },
    hold: names => {
      for (const name of names) {
        held.add(name);
      }
      write(heldKey, [...held], 0);
    },
    forget: names => {
      for (const name of names) {
        held.delete(name);
      }
      write(heldKey, [...held], 0);
    },
    takeFrozenCells: async () => {
      const heldLocks = await readHeldLocks(locks);
      const frozen = listKeys(storage)
        .filter(key => key.startsWith(prefix) && key !== tabKey && key !== heldKey)
        .flatMap(key => {
          try {
            const parsed = v.safeParse(recordSchema, JSON.parse(storage?.getItem(key) ?? 'null'));
            if (!parsed.success) {
              return [];
            }
            // A held lock means its tab still runs these cells, however busy it is. The stamp stands
            // in only where locks are unreadable.
            const isLive =
              heldLocks === undefined ? now() - parsed.output.stamp <= STALE_MS : heldLocks.has(key);
            if (isLive) {
              return [];
            }
            storage?.removeItem(key);
            return parsed.output.cells;
          } catch {
            return [];
          }
        });
      return [...new Set(frozen)];
    }
  };
}

/*
 * Helpers.
 */

async function readHeldLocks(locks: TabLocks | undefined): Promise<ReadonlySet<string> | undefined> {
  if (locks === undefined) {
    return undefined;
  }
  try {
    const snapshot = await locks.query();
    return new Set((snapshot.held ?? []).flatMap(lock => (lock.name === undefined ? [] : [lock.name])));
  } catch {
    return undefined;
  }
}

function listKeys(storage: RecordStorage | undefined): readonly string[] {
  try {
    if (storage === undefined) {
      return [];
    }
    return Array.from({length: storage.length}, (_, index) => storage.key(index) ?? '');
  } catch {
    return [];
  }
}
