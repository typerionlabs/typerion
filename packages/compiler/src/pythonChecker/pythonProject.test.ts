import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computePythonProject, PACKAGE_ROOT} from '#/pythonChecker/pythonProject.ts';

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

  it('records each verbatim private source path independently of public module aliases', () => {
    const cells = [
      pythonCell('fetch-users', 'prefix = "😀"\r\nvalue = 1\r\n__all__ = ["value"]\r\n'),
      pythonCell('fetch_users', 'other = 2\n__all__ = ["other"]\n'),
      pythonCell('__init__', 'private = 3\n'),
      pythonCell('class', 'keyword = 4\n__all__ = ["keyword"]\n')
    ];
    const project = computePythonProject(cells);
    expect(project.sourcePathByCell).toEqual(
      new Map([
        ['fetch-users', '/notebook/_cell/_source_0.py'],
        ['fetch_users', '/notebook/_cell/_source_1.py'],
        ['__init__', '/notebook/_cell/_source_2.py'],
        ['class', '/notebook/_cell/_source_3.py']
      ])
    );
    for (const cell of cells) {
      const path = project.sourcePathByCell.get(cell.name);
      expect(path).toBeDefined();
      expect(path === undefined ? undefined : project.files.get(path)).toBe(cell.source);
    }
    expect(project.files.has('/notebook/cell/fetch_users.pyi')).toBe(false);
  });

  it('reassigns private owner paths after cell order, name and membership changes', () => {
    const first = pythonCell('first', 'value = 1\n__all__ = ["value"]\n');
    const second = pythonCell('second', 'other = 2\n__all__ = ["other"]\n');
    expect(computePythonProject([second, first]).sourcePathByCell).toEqual(
      new Map([
        ['second', '/notebook/_cell/_source_0.py'],
        ['first', '/notebook/_cell/_source_1.py']
      ])
    );
    const renamed = {...first, name: 'renamed'};
    expect(computePythonProject([renamed]).sourcePathByCell).toEqual(
      new Map([['renamed', '/notebook/_cell/_source_0.py']])
    );
    expect(computePythonProject([]).sourcePathByCell).toEqual(new Map());
  });

  it('isolates installed wheel paths from generated notebook modules', () => {
    const project = computePythonProject(
      [pythonCell('producer', 'value = "notebook"\n__all__ = ["value"]')],
      new Map([
        ['_cell/_source_0.py', 'value = False'],
        ['captions/__init__.py', 'from .api import caption'],
        ['captions/api.pyi', 'def caption() -> str: ...']
      ])
    );

    expect(project.files.get('/notebook/_cell/_source_0.py')).toContain('value = "notebook"');
    expect(project.files.get(`${PACKAGE_ROOT}/_cell/_source_0.py`)).toBe('value = False');
    expect(project.files.get(`${PACKAGE_ROOT}/captions/api.pyi`)).toBe('def caption() -> str: ...');
  });

  it('stubs an imported notebook at its import path, inside packages, sharing only its `__all__`', () => {
    const project = computePythonProject(
      [],
      new Map(),
      new Map([['typerion.handle.milo.my_data', 'peak = 1.0\nhidden = 2\n__all__ = ["peak"]\n']])
    );

    expect([...project.files.keys()].filter(path => path.includes('handle'))).toEqual([
      '/notebook/typerion/handle/__init__.pyi',
      '/notebook/typerion/handle/milo/__init__.pyi',
      '/notebook/typerion/handle/milo/my_data.pyi'
    ]);
    expect(project.files.get('/notebook/typerion/handle/milo/my_data.pyi')).toBe(
      '__all__ = ["peak"]\nfrom _notebook._source_0 import peak as peak\n'
    );
    expect(() => computePythonProject([], new Map(), new Map([['typerion.view', '']]))).toThrow(
      "typerion.view isn't a notebook's Python path."
    );
  });

  it.each([
    '../notebook/_cell/_source_0.py',
    '/notebook/_shared_types.py',
    'captions/../../notebook/_shared_type_owners.py',
    'captions\\api.py',
    'captions/./api.py',
    'captions//api.py',
    'captions/\0api.py'
  ])('rejects a non-installed package source path %j', path => {
    expect(() => computePythonProject([], new Map([[path, 'value = False']]))).toThrow(
      'Invalid installed Python source path'
    );
  });
});

/*
 * Helpers.
 */

function pythonCell(name: string, source: string): Cell {
  return {...FIELDS, name, source, language: 'py'};
}
