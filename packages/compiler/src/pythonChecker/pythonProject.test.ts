import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computePythonProject} from '#/pythonChecker/pythonProject.ts';

/*
 * Constants.
 */

const FIELDS = {read: undefined, classes: [], attributes: [], shell: undefined} as const;

/*
 * Tests.
 */

describe('computePythonProject', () => {
  it('keeps only explicitly shared names associated with their owning cells', () => {
    const project = computePythonProject([
      pythonCell('fetch-users', "value = 3\nprivate = 'hidden'\n__all__ = ['value', 'value']"),
      pythonCell('consumer', "from cell.fetch_users import value\ntotal = value + 1\n__all__ = ['total']"),
      pythonCell('implicit', 'value = 1'),
      {...FIELDS, name: 'typescript', language: 'ts', source: 'export const other = 1;'}
    ]);

    expect([...project.sharedNames.values()].map(({cellName, name}) => ({cellName, name}))).toEqual([
      {cellName: 'fetch-users', name: 'value'},
      {cellName: 'consumer', name: 'total'}
    ]);
  });

  it('retains the shared names of a valid cell whose name is a Python keyword', () => {
    const project = computePythonProject([
      pythonCell('class', "value = 1\n__all__ = ['value']"),
      pythonCell('valid', "value = 'milo'\n__all__ = ['value']")
    ]);

    expect([...project.sharedNames.values()].map(({cellName, name}) => ({cellName, name}))).toEqual([
      {cellName: 'class', name: 'value'},
      {cellName: 'valid', name: 'value'}
    ]);
  });
});

/*
 * Helpers.
 */

function pythonCell(name: string, source: string): Cell {
  return {...FIELDS, name, source, language: 'py'};
}
