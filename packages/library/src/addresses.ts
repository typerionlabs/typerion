import {CATALOG_ADDRESSES} from '#/catalogAddresses.ts';

/** Every library address without loading notebooks, builds or constant data. */
export const LIBRARY_ADDRESSES: readonly {readonly workspace: string; readonly name: string}[] =
  Object.freeze(Object.values(CATALOG_ADDRESSES));
