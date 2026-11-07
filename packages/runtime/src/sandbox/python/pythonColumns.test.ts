import {expect, test} from 'vite-plus/test';

import {readPythonColumnSidecar} from '#/sandbox/python/pythonColumns.ts';
import {attachTableColumns} from '#/sandbox/tableColumns.ts';

const DAG_DEPTH = 12;
const ARRAY_SIDECAR_MAPS = 2;

test('shared input DAGs produce linear sidecars with one schema-bearing leaf', () => {
  const columns = [{name: 'day', type: 'date', hasBlank: false}] as const;
  const rows = attachTableColumns([], columns);
  const graph = Array.from({length: DAG_DEPTH}).reduce<unknown>(child => ({left: child, right: child}), rows);
  const sidecar = readPythonColumnSidecar(graph);
  if (sidecar === undefined) {
    throw new Error('The shared leaf must keep its declared schema.');
  }
  const leaf = Array.from({length: DAG_DEPTH}).reduce<ReadonlyMap<unknown, unknown>>(current => {
    const left = current.get('left');
    expect(left).toBe(current.get('right'));
    if (!(left instanceof Map)) {
      throw new Error('Each DAG level must share one schema node.');
    }
    return left;
  }, sidecar);
  expect(leaf.get('columnTypes')).toEqual(columns);
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (!(value instanceof Map) || seen.has(value)) {
      return;
    }
    seen.add(value);
    for (const child of value.values()) {
      visit(child);
    }
  };
  visit(sidecar);
  expect(seen.size).toBe(DAG_DEPTH + ARRAY_SIDECAR_MAPS);
  expect(Object.keys(rows)).toEqual([]);
});

test('sidecars preserve typed Map cycles, aliases and numeric keys without keeping schema-free cycles', () => {
  const columns = [{name: 'ok', type: 'boolean', hasBlank: false}] as const;
  const rows = attachTableColumns([], columns);
  const first = new Map<unknown, unknown>();
  const second = new Map<unknown, unknown>([
    ['back', first],
    ['rows', rows],
    ['again', rows]
  ]);
  first.set(7, second);
  const sidecar = readPythonColumnSidecar(first);
  const nested = sidecar?.get(7);
  if (!(nested instanceof Map)) {
    throw new Error('The numeric Map key must keep its schema path.');
  }
  expect(nested.get('back')).toBe(sidecar);
  expect(nested.get('rows')).toBe(nested.get('again'));
  const leaf = nested.get('rows');
  if (!(leaf instanceof Map)) {
    throw new Error('The Map-held table must have a schema node.');
  }
  expect(leaf.get('columnTypes')).toEqual(columns);
  const schemaFree = new Map<unknown, unknown>();
  schemaFree.set('self', schemaFree);
  expect(readPythonColumnSidecar(schemaFree)).toBeUndefined();
});
