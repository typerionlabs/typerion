import type {ResultColumn} from '@typerionlabs/format';

import {readTableColumns} from '#/sandbox/tableColumns.ts';

type ColumnNode = {
  readonly kind: 'array' | 'map' | 'record';
  readonly columns: readonly ResultColumn[] | undefined;
  readonly children: Map<unknown, ColumnNode>;
  readonly parents: Set<ColumnNode>;
};

/** Builds the owned toPy schema sidecar without expanding shared aliases into separate trees. */
export function readPythonColumnSidecar(value: unknown): ReadonlyMap<unknown, unknown> | undefined {
  const nodes = new WeakMap<object, ColumnNode>();
  const needed = new Set<ColumnNode>();
  const collect = (member: unknown): ColumnNode | undefined => {
    if (member === null || typeof member !== 'object') {
      return undefined;
    }
    const existing = nodes.get(member);
    if (existing !== undefined) {
      return existing;
    }
    const node = createColumnNode(member);
    if (node === undefined) {
      return undefined;
    }
    nodes.set(member, node);
    if (node.columns !== undefined) {
      needed.add(node);
    }
    for (const [key, childValue] of node.kind === 'map'
      ? (member as ReadonlyMap<unknown, unknown>)
      : Object.entries(member)) {
      const child = collect(childValue);
      if (child !== undefined) {
        node.children.set(key, child);
        child.parents.add(node);
      }
    }
    return node;
  };
  const root = collect(value);
  // Propagate relevance after discovery so schema-free cycles disappear, while typed cycles retain
  // the same shared sidecar nodes regardless of the path that first reached them.
  for (const node of needed) {
    for (const parent of node.parents) {
      needed.add(parent);
    }
  }
  const sidecars = new Map(
    [...needed].map(node => {
      const children = new Map<unknown, unknown>();
      const sidecar = node.kind === 'array' ? new Map<unknown, unknown>([['values', children]]) : children;
      if (node.columns !== undefined) {
        sidecar.set('columnTypes', node.columns);
      }
      return [node, {sidecar, children}] as const;
    })
  );
  for (const [node, own] of sidecars) {
    for (const [key, child] of node.children) {
      const nested = sidecars.get(child);
      if (nested !== undefined) {
        own.children.set(key, nested.sidecar);
      }
    }
  }
  return root === undefined ? undefined : sidecars.get(root)?.sidecar;
}

function createColumnNode(member: object): ColumnNode | undefined {
  let kind: ColumnNode['kind'] = 'record';
  let columns: readonly ResultColumn[] | undefined;
  if (Array.isArray(member)) {
    kind = 'array';
    columns = readTableColumns(member);
  } else if (member instanceof Map) {
    kind = 'map';
  } else {
    const prototype = Object.getPrototypeOf(member);
    if (prototype !== Object.prototype && prototype !== null) {
      return undefined;
    }
  }
  return {kind, columns, children: new Map(), parents: new Set()};
}
