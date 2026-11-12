import {describe, expect, test} from 'vitest';

import {checkIsPageReloadSpent, claimPageReload} from '#/lib/pageReload.ts';

/*
 * Constants.
 */

const ADDRESS = 'https://milo.example/notebooks/stars';

/*
 * Tests.
 */

describe('claimPageReload', () => {
  test('lets a page reload once for a version, and spends it', () => {
    const storage = createStorage('keeping');

    expect(checkIsPageReloadSpent(storage, ADDRESS, 2)).toBe(false);
    expect(claimPageReload(storage, ADDRESS, 2)).toBe('reload');
    expect(checkIsPageReloadSpent(storage, ADDRESS, 2)).toBe(true);
    expect(claimPageReload(storage, ADDRESS, 2)).toBe('refuse');
  });

  test('keeps a reload apart for each address and version', () => {
    const storage = createStorage('keeping');
    claimPageReload(storage, ADDRESS, 2);

    expect(claimPageReload(storage, ADDRESS, 3)).toBe('reload');
    expect(claimPageReload(storage, `${ADDRESS}/other`, 2)).toBe('reload');
  });

  test.each([
    ['no storage', undefined],
    ['storage that throws', createStorage('refusing')]
  ])("never reloads with %s, so a page can't reload in a loop", (_case, storage) => {
    expect(claimPageReload(storage, ADDRESS, 2)).toBe('refuse');
    expect(checkIsPageReloadSpent(storage, ADDRESS, 2)).toBe(true);
  });
});

/*
 * Helpers.
 */

/** A session storage that keeps what it's given, or throws on every use, as a locked-down browser's. */
function createStorage(behavior: 'keeping' | 'refusing'): Storage {
  const items = new Map<string, string>();
  const refuse = () => {
    throw new DOMException('Storage is disabled.', 'SecurityError');
  };
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    key: index => [...items.keys()][index] ?? null,
    getItem: key => (behavior === 'refusing' ? refuse() : (items.get(key) ?? null)),
    setItem: (key, value) => (behavior === 'refusing' ? refuse() : void items.set(key, value)),
    removeItem: key => void items.delete(key)
  };
}
