import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {checkIsExpandable, inspectLevel, UNREADABLE_PREVIEW} from '#/sandbox/inspectValue.ts';
import {signal} from '#/sandbox/signals.ts';
import {inspectedLevelSchema} from '#/schemas/outputValues.ts';

/*
 * Tests.
 */

describe('inspectLevel', () => {
  test('lists object, array, map and set children with previews', () => {
    expect(inspectLevel({city: 'Seattle', hours: [1, 2]}, [])).toEqual({
      outcome: 'children',
      entries: [
        {label: 'city', preview: '"Seattle"'},
        {label: 'hours', preview: '[1, 2]', isExpandable: true}
      ],
      totalCount: 2
    });
    expect(inspectLevel(new Map([['a', {b: 1}]]), [])).toMatchObject({
      entries: [{label: '"a"', separator: '=>', preview: '{b: 1}', isExpandable: true}]
    });
    expect(inspectLevel(new Set(['x']), [])).toMatchObject({entries: [{label: '0', preview: '"x"'}]});
    expect(inspectLevel(new Float64Array([1.5, 2]), [])).toMatchObject({
      entries: [
        {label: '0', preview: '1.5'},
        {label: '1', preview: '2'}
      ]
    });
  });

  test('caps a level and counts its children, reading only the ones it shows', () => {
    const many = new Proxy(
      Array.from({length: 250}, (_, index) => index),
      {
        get: (target, key, receiver) => {
          if (key === '200') {
            throw new Error('Read past the level.');
          }
          return Reflect.get(target, key, receiver);
        }
      }
    );
    const level = inspectLevel(many, []);

    expect(level).toMatchObject({outcome: 'children', totalCount: 250});
    expect(level.outcome === 'children' && level.entries).toHaveLength(100);
    expect(inspectLevel(new Set(Array.from({length: 1_000_000}, (_, index) => index)), [])).toMatchObject({
      totalCount: 1_000_000
    });
  });

  test('follows a path of child indices, through a cycle, and says when it leads nowhere', () => {
    const node: {name: string; self?: unknown} = {name: 'loop'};
    node.self = node;
    const root = {list: [new Map([['k', node]])]};

    expect(inspectLevel(root, [0, 0, 0, 1, 1])).toMatchObject({
      entries: [
        {label: 'name', preview: '"loop"'},
        {label: 'self', preview: '{name: "loop", self: [Circular]}', isExpandable: true}
      ]
    });
    expect(inspectLevel(root, [5])).toEqual({outcome: 'gone'});
    expect(inspectLevel(root, [0, 0, 0, 0, 0])).toEqual({outcome: 'gone'});
  });

  test('lists a throwing getter in words beside its siblings, and a throwing value as unreadable', () => {
    const hostile = {
      ok: 1,
      get bad(): never {
        throw new Error('no');
      }
    };
    const unlistable = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('no keys');
        }
      }
    );

    expect(inspectLevel(hostile, [])).toMatchObject({
      entries: [
        {label: 'ok', preview: '1'},
        {label: 'bad', preview: UNREADABLE_PREVIEW}
      ]
    });
    expect(inspectLevel(unlistable, [])).toEqual({outcome: 'unreadable'});
    expect(checkIsExpandable(unlistable)).toBe(false);
  });

  test('a markup string stays text, quoted as any string is', () => {
    expect(inspectLevel({html: '<img src=x onerror=alert(1)>'}, [])).toMatchObject({
      entries: [{label: 'html', preview: '"<img src=x onerror=alert(1)>"'}]
    });
  });
});

describe('inspectLevel answers the host can read', () => {
  test('clamps a long key to one short line', () => {
    const level = inspectLevel({['k'.repeat(2000)]: 1}, []);

    expect(v.is(inspectedLevelSchema, level)).toBe(true);
    expect(level).toMatchObject({entries: [{label: expect.stringMatching(/^k+…$/)}]});
  });

  test('answers unreadable for a count that is no whole number, which the host would refuse', () => {
    class Endless extends Set<number> {
      override get size(): number {
        return Number.POSITIVE_INFINITY;
      }
    }
    const fractional = new Proxy([1, 2], {
      get: (target, key, receiver) => (key === 'length' ? 1.5 : Reflect.get(target, key, receiver))
    });

    expect(inspectLevel(new Endless([1]), [])).toEqual({outcome: 'unreadable'});
    expect(inspectLevel(fractional, [])).toEqual({outcome: 'unreadable'});
    expect(inspectLevel({inner: fractional}, [])).toMatchObject({entries: [{label: 'inner'}]});
    expect(v.is(inspectedLevelSchema, inspectLevel({inner: fractional}, []))).toBe(true);
  });

  test('marks only the array entry whose read throws', () => {
    const items = new Proxy([1, 2, 3], {
      get: (target, key, receiver) => {
        if (key === '1') {
          throw new Error('no');
        }
        return Reflect.get(target, key, receiver);
      }
    });

    expect(inspectLevel(items, [])).toMatchObject({
      outcome: 'children',
      entries: [{preview: '1'}, {preview: UNREADABLE_PREVIEW}, {preview: '3'}]
    });
  });
});

describe('checkIsExpandable', () => {
  test('stops at the first own key, so a huge object costs no more than a small one', () => {
    const keys = Array.from({length: 10_000}, (_, index) => `k${index}`);
    const reads = {count: 0};
    const huge = new Proxy(Object.fromEntries(keys.map(key => [key, 1])), {
      getOwnPropertyDescriptor: (target, key) => {
        reads.count += 1;
        return Reflect.getOwnPropertyDescriptor(target, key);
      }
    });

    expect(checkIsExpandable(huge)).toBe(true);
    expect(reads.count).toBeLessThan(10);
  });

  test('stops at the first inherited key of an object with none of its own', () => {
    const reads = {count: 0};
    const inherited = new Proxy(
      Object.fromEntries(Array.from({length: 10_000}, (_, index) => [`k${index}`, 1])),
      {
        getOwnPropertyDescriptor: (target, key) => {
          reads.count += 1;
          return Reflect.getOwnPropertyDescriptor(target, key);
        }
      }
    );

    expect(checkIsExpandable(Object.create(inherited))).toBe(false);
    expect(reads.count).toBeLessThan(10);
  });

  test('treats dates, errors, functions, signals, empty collections and text as leaves', () => {
    const leaves = [new Date(0), new Error('x'), () => 1, signal(1), {}, [], new Map(), 'text', 1n, null];

    expect(leaves.map(checkIsExpandable)).toEqual(leaves.map(() => false));
  });
});
