import {describe, expect, test} from 'vite-plus/test';

import {freezeCellExports, freezeOwnedData} from '#/sandbox/ownedData.ts';

/*
 * Tests.
 */

describe('owned plain data', () => {
  test('protects nested data, aliases, cycles, symbols and shallow-frozen containers', () => {
    const symbol = Symbol('value');
    const row = {n: 1};
    const data: {rows: {n: number}[]; self?: unknown; [symbol]: {n: number}} = {rows: [row], [symbol]: row};
    data.self = data;
    Object.freeze(data);

    freezeCellExports({data, alias: row});

    expect(() => {
      row.n = 2;
    }).toThrow(TypeError);
    expect(() => {
      data.rows.push({n: 2});
    }).toThrow(TypeError);
    expect(data[symbol].n).toBe(1);
    expect(data.self).toBe(data);
  });

  test('protects null-prototype records and plain data from a view realm', () => {
    const record = Object.assign(Object.create(null) as {n: number}, {n: 1});
    const frame = document.createElement('iframe');
    document.body.append(frame);
    try {
      const foreign = frame.contentWindow as unknown as typeof globalThis;
      const row = foreign.Object.assign(new foreign.Object(), {n: 1});
      const rows = foreign.Array.of(row);
      freezeOwnedData([record, rows]);
      expect(() => {
        record.n = 2;
      }).toThrow(TypeError);
      expect(() => {
        row.n = 2;
      }).toThrow(TypeError);
      expect(() => {
        rows.push(row);
      }).toThrow();
      expect(rows).toHaveLength(1);
    } finally {
      frame.remove();
    }
  });

  test('keeps opaque values outside the freeze promise, even inside plain data', () => {
    class Counter {
      n = 1;
    }
    const state = {n: 0};
    const next = () => {
      state.n += 1;
      return state.n;
    };
    const values = {
      bytes: new Uint8Array([1]),
      map: new Map([['a', 1]]),
      set: new Set([1]),
      date: new Date('2026-01-01'),
      instance: new Counter(),
      next,
      element: document.createElement('p'),
      file: new File(['file'], 'sample.txt'),
      blob: new Blob(['blob'])
    };

    freezeOwnedData([values]);

    for (const value of Object.values(values)) {
      expect(Object.isFrozen(value)).toBe(false);
    }
    values.bytes[0] = 2;
    values.map.set('b', 2);
    values.set.add(2);
    values.date.setUTCFullYear(2027);
    values.instance.n = 2;
    values.element.textContent = 'changed';
    expect(values.bytes[0]).toBe(2);
    expect(values.map.get('b')).toBe(2);
    expect(values.set.has(2)).toBe(true);
    expect(values.date.getUTCFullYear()).toBe(2027);
    expect(values.instance.n).toBe(2);
    expect(values.next()).toBe(1);
    expect(values.next()).toBe(2);
    expect(values.element.textContent).toBe('changed');
  });

  test('does not invoke accessors or freeze their hidden state', () => {
    const state = {reads: 0, n: 1};
    const value = {
      get n() {
        state.reads += 1;
        return state.n;
      }
    };
    freezeOwnedData([value]);
    expect(state.reads).toBe(0);
    state.n = 2;
    expect(value.n).toBe(2);
  });

  test('leaves rejecting reflection and freeze traps opaque without blocking sibling data', () => {
    const hidden = {n: 1};
    const unreadable = new Proxy(hidden, {
      ownKeys() {
        throw new Error('Opaque reflection.');
      }
    });
    const mutable = {n: 1};
    const unfreezable = new Proxy(mutable, {
      preventExtensions() {
        throw new Error('Opaque state.');
      }
    });
    const data = {n: 1};
    freezeCellExports({unreadable, unfreezable, data});
    hidden.n = 2;
    mutable.n = 2;
    expect(hidden.n).toBe(2);
    expect(mutable.n).toBe(2);
    expect(() => {
      data.n = 2;
    }).toThrow(TypeError);
  });

  test('bounds inspection even when accessors make candidate arrays opaque', () => {
    const overHalfPropertyBudget = 300_000;
    const values = Array.from({length: 2}, () => Array.from({length: overHalfPropertyBudget}));
    for (const value of values) {
      Object.defineProperty(value, '0', {
        get() {
          throw new Error('The accessor must not run.');
        }
      });
    }
    const untouched = {n: 1};
    expect(() => freezeOwnedData([...values, untouched])).toThrow('500,000 properties');
    untouched.n = 2;
    expect(untouched.n).toBe(2);
  });

  test('walks very deep data without using the call stack', () => {
    const leaf = {n: 1};
    const root = Array.from({length: 10_000}).reduce<object>(child => ({child}), leaf);
    freezeOwnedData([root]);
    expect(() => {
      leaf.n = 2;
    }).toThrow(TypeError);
  });

  test('rejects oversized graphs before freezing any of them', () => {
    const rows = Array.from({length: 100_000}, (_, n) => ({n}));
    expect(() => freezeOwnedData([rows])).toThrow('Share a smaller result.');
    rows[0]!.n = -1;
    rows.push({n: 100_001});
    expect(rows[0]!.n).toBe(-1);
  });

  test('rejects oversized flat arrays and records without publishing partial protection', () => {
    const row = Object.fromEntries(Array.from({length: 500_001}, (_, n) => [n, n]));
    expect(() => freezeOwnedData([row])).toThrow('500,000 properties');
    row[0] = -1;
    expect(row[0]).toBe(-1);
    expect(() => freezeOwnedData([Array.from({length: 1_000_000})])).toThrow('Share a smaller result.');
  });

  test('walks exports without freezing an ESM namespace or a nested namespace', async () => {
    const url = URL.createObjectURL(new Blob(['export const data = {n:1};'], {type: 'text/javascript'}));
    try {
      // A real namespace has exotic descriptors that an ordinary object cannot reproduce.
      const module = await import(/* @vite-ignore */ url);
      freezeCellExports(module);
      freezeOwnedData([{module}]);
      expect(() => {
        module.data.n = 2;
      }).toThrow(TypeError);
      expect(module.data.n).toBe(1);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
});
