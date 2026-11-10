import {describe, expect, test} from 'vite-plus/test';

import {
  collectPickReferences,
  makeTransportPick,
  preparePickClone,
  readTransportPick,
  restorePickReply
} from '#/sandbox/pickTransport.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import {captureReaderValue, prepareReaderFileInputs} from '#/sandbox/readerFiles.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';

describe('chart pick transport', () => {
  test('captures picks through class instances without breaking direct aliases', () => {
    const pick = revivePickData({
      kind: 'axis',
      axis: {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]},
      part: {kind: 'range', range: [2, 4]}
    });
    class Holder {
      readonly value: unknown;

      constructor(value: unknown) {
        this.value = value;
      }
    }
    const holder = new Holder(pick);
    const captured = captureReaderValue({holder, alias: pick, again: holder});
    expect(captured).toBeDefined();
    expect(captured!.value.holder).toBe(captured!.value.again);
    expect(captured!.value.holder.value).toBe(captured!.value.alias);
    expect(readTransportPick(captured!.value.alias)?.kind).toBe('axis');
  });

  test('captures getter-only picks and restores their aliases over a message channel', async () => {
    const pick = revivePickData({
      kind: 'axis',
      axis: undefined,
      part: {kind: 'range', range: [2, 4]}
    });
    const calls = {count: 0};
    const source = {
      get selected() {
        expect(this).toBe(source);
        calls.count += 1;
        return pick;
      },
      get alias() {
        calls.count += 1;
        return pick;
      }
    };
    const captured = captureReaderValue(source);
    expect(calls.count).toBe(2);
    expect(captured).toBeDefined();
    expect(captured!.value.selected).toBe(captured!.value.alias);
    expect(readTransportPick(captured!.value.selected)).toMatchObject({
      kind: 'axis',
      part: {kind: 'range', range: [2, 4]}
    });

    const prepared = preparePickClone(captured!.value);
    const channel = new MessageChannel();
    const received = new Promise<unknown>(resolve => {
      channel.port1.onmessage = event => {
        channel.port1.close();
        channel.port2.close();
        resolve(event.data);
      };
    });
    channel.port2.postMessage({reply: prepared.value, picks: prepared.picks});
    const restored = restorePickReply(await received) as {
      selected: {contains: (value: unknown) => boolean};
      alias: unknown;
    };
    expect(restored.selected).toBe(restored.alias);
    expect(restored.selected.contains(3)).toBe(true);
    expect(restored.selected.contains(5)).toBe(false);
  });

  test('preserves cycles and native containers around a getter-only pick', () => {
    const pick = revivePickData({kind: 'axis', axis: undefined, part: {kind: 'all'}});
    const date = new Date('2024-01-01T00:00:00Z');
    const source: {
      readonly selected: typeof pick;
      self?: unknown;
      readonly map: Map<string, unknown>;
      readonly set: Set<unknown>;
      readonly date: Date;
    } = {
      get selected() {
        return pick;
      },
      map: new Map([['date', date]]),
      set: new Set([date]),
      date
    };
    source.self = source;
    const captured = captureReaderValue(source);
    expect(captured).toBeDefined();
    expect(captured!.value.self).toBe(captured!.value);
    expect(captured!.value.map.get('date')).toEqual(date);
    expect(captured!.value.set).toEqual(source.set);
    expect(captured!.value.date.getTime()).toBe(date.getTime());
    expect(readTransportPick(captured!.value.selected)?.kind).toBe('axis');
  });

  test('captures getter-only points metadata and evaluates non-pick getters once', () => {
    const rows = attachTableColumns([], [{name: 'n', type: 'number', hasBlank: false}]);
    const pick = revivePickData({kind: 'points', rows});
    const captured = captureReaderValue({
      get selected() {
        return pick;
      }
    });
    const data = readTransportPick(captured?.value.selected);
    expect(data?.kind).toBe('points');
    if (data?.kind === 'points') {
      expect(readTableColumns(data.rows)).toEqual([{name: 'n', type: 'number', hasBlank: false}]);
    }
    const calls = {count: 0};
    const ordinary = captureReaderValue({
      get value() {
        calls.count += 1;
        return 42;
      }
    });
    expect(ordinary?.value.value).toBe(42);
    expect(calls.count).toBe(1);
  });

  test('keeps valid exports when a getter refuses capture', () => {
    const bad = {
      get value(): never {
        throw new Error('refused');
      }
    };
    const good = {
      get value() {
        return 42;
      }
    };
    expect(captureReaderValue(bad)).toBeUndefined();
    expect(captureReaderValue(good)?.value.value).toBe(42);
  });

  test('retains native refusal beside enumerable getters', () => {
    for (const nativeValue of [new WeakSet(), new WeakMap(), Promise.resolve(42), Object(Symbol('opaque'))]) {
      expect(
        captureReaderValue({
          get answer() {
            return 42;
          },
          nativeValue
        })
      ).toBeUndefined();
    }
  });

  test('does not invoke accessors while validating private reply references', () => {
    const calls = {count: 0};
    const reply = {
      get selected() {
        calls.count += 1;
        return {};
      }
    };
    expect(() => restorePickReply({reply, picks: [{target: {}, data: {}}]})).toThrow();
    expect(calls.count).toBe(0);
  });

  test('keeps cloneable accessor peers bound to their original receiver beside a pick', () => {
    class Peer {
      constructor() {
        Object.defineProperty(this, 'value', {
          enumerable: true,
          get() {
            return this.read();
          }
        });
      }

      read(): string {
        return 'kept';
      }
    }
    const peer = new Peer();
    const pick = revivePickData({
      kind: 'axis',
      axis: undefined,
      part: {kind: 'range', range: [2, 4]}
    });
    const captured = captureReaderValue({peer, pick});
    expect(captured?.value.peer).toEqual({value: 'kept'});
    expect(readTransportPick(captured?.value.pick)).toMatchObject({
      kind: 'axis',
      part: {kind: 'range', range: [2, 4]}
    });
  });

  test('ignores overridden Map and Set iterators while preserving files, tables and picks', async () => {
    const rows = attachTableColumns([{n: 1}], [{name: 'n', type: 'number', hasBlank: false}]);
    const file = new File(['data'], 'data.txt');
    const pick = revivePickData({
      kind: 'points',
      rows: attachTableColumns([], [{name: 'n', type: 'number', hasBlank: false}])
    });
    const map = new Map<unknown, unknown>([
      ['pick', pick],
      ['rows', rows],
      ['file', file]
    ]);
    const set = new Set<unknown>([map, pick, file]);
    const refuseIteration = () => {
      throw new Error('authored iterator ran');
    };
    Object.defineProperty(map, Symbol.iterator, {value: refuseIteration});
    Object.defineProperty(set, Symbol.iterator, {value: refuseIteration});
    const captured = captureReaderValue({map, set, pick, rows, file});
    expect(captured).toBeDefined();
    const value = captured!.value;
    expect(value.map.get('pick')).toBe(value.pick);
    expect(value.set.has(value.map)).toBe(true);
    expect(value.set.has(value.pick)).toBe(true);
    // WebKit clones separate `File` wrappers, so native aliases follow the captured reference key.
    const setFile = [...value.set].find(member => member instanceof File);
    for (const member of [value.file, value.map.get('file'), setFile]) {
      expect(member).toBeInstanceOf(File);
      if (!(member instanceof File)) {
        throw new Error('A captured file lost its native value.');
      }
      expect(member.name).toBe('data.txt');
      expect(await member.text()).toBe('data');
    }
    const files = prepareReaderFileInputs(
      {source: {language: 'typescript', values: value, leftBehind: {}}},
      [],
      'python'
    );
    expect(files.references).toHaveLength(1);
    expect(new Set(files.occurrences.map(occurrence => occurrence.fileKey))).toEqual(
      new Set([files.references[0]!.key])
    );
    expect(value.map.get('rows')).toBe(value.rows);
    expect(readTableColumns(value.rows)).toEqual([{name: 'n', type: 'number', hasBlank: false}]);
    expect(readTransportPick(value.pick)?.kind).toBe('points');
    const ordinaryMap = new Map([[1, 2]]);
    const ordinarySet = new Set([1]);
    Object.defineProperty(ordinaryMap, Symbol.iterator, {value: refuseIteration});
    Object.defineProperty(ordinarySet, Symbol.iterator, {value: refuseIteration});
    expect(captureReaderValue({map: ordinaryMap, set: ordinarySet})).toBeDefined();
  });

  test('captures pick aliases and keeps empty points table metadata', () => {
    const rows = attachTableColumns([], [{name: '__value', type: 'number', hasBlank: false}]);
    const pick = revivePickData({kind: 'points', rows});
    const captured = captureReaderValue({first: pick, second: pick});
    expect(captured).toBeDefined();
    expect(captured!.value.first).toBe(captured!.value.second);
    const data = readTransportPick(captured!.value.first);
    expect(data?.kind).toBe('points');
    if (data?.kind === 'points') {
      expect(readTableColumns(data.rows)).toEqual([{name: '__value', type: 'number', hasBlank: false}]);
    }
  });

  test('revives only sidecar identities and restores contains after a clone', () => {
    const value = makeTransportPick({
      kind: 'axis',
      axis: undefined,
      part: {kind: 'range', range: [1, 3], open: 'end'}
    });
    const reply = {type: 'result', exports: {a: value, b: value}};
    const transport = structuredClone({reply, picks: collectPickReferences(reply)});
    const restored = restorePickReply(transport) as typeof reply;
    expect(restored.exports.a).toBe(restored.exports.b);
    expect(readTransportPick(restored.exports.a)?.kind).toBe('axis');
    if (!('contains' in restored.exports.a) || typeof restored.exports.a.contains !== 'function') {
      throw new Error('The restored pick has no contains method.');
    }
    const contains = restored.exports.a.contains;
    expect(contains(2)).toBe(true);
    expect(contains(3)).toBe(false);
    expect(readTransportPick({data: {kind: 'axis'}})).toBeUndefined();
  });

  test('rejects a sidecar that points outside the received graph', () => {
    const target = makeTransportPick({kind: 'point', isPicked: false, row: null, x: null});
    expect(() => restorePickReply({reply: {}, picks: collectPickReferences(target)})).toThrow();
  });

  test('rejects duplicate targets before parsing and bounds shared payload restoration', () => {
    const data = {
      kind: 'axis',
      axis: {
        kind: 'category',
        channel: 'x',
        title: 'x',
        categories: Array.from({length: 10000}, (_, i) => i),
        isOrdered: false
      },
      part: {kind: 'all'}
    };
    const target = {data};
    expect(() =>
      restorePickReply({
        reply: target,
        picks: [
          {target, data},
          {target, data}
        ]
      })
    ).toThrow();
    const targets = Array.from({length: 4000}, () => ({data}));
    expect(() =>
      restorePickReply({reply: targets, picks: targets.map(item => ({target: item, data}))})
    ).toThrow();
  });
});
