import type {EntityState} from '@reduxjs/toolkit';

/** Prototype-free storage preserves author-controlled keys as ordinary entries. */
export function createEntityState<T>(): EntityState<T, string> {
  return {ids: [], entities: Object.create(null)};
}
