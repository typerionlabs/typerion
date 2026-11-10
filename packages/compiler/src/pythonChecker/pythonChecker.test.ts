import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {describe, expect, it, vi} from 'vite-plus/test';

import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import type {CellSpan} from '#/types/language.ts';
import type {PythonChecker} from '#/types/python.ts';
import {Workspace} from '#/vendor/ty/ty_wasm.js';

const FIELDS = {read: undefined, classes: [], attributes: [], shell: undefined} as const;

it('Python review: recovers after a successful response fails while its Wasm body is read', async () => {
  const broken = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error('The checker download stopped.'));
      }
    }),
    {headers: {'Content-Type': 'application/wasm'}}
  );
  await expect(loadPythonChecker(broken)).rejects.toThrow();

  const checker = await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
  const read = readNotebookFile(
    '---\ntyperion: 1\n---\n```py {#producer}\nvalue = 21.0\n__all__ = ["value"]\n```\n'
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the Python notebook to read, not ${read.problems[0].code}.`);
  }

  expect(await checker.check(read.notebook.cells)).toEqual(
    new Map([['producer', new Map([['value', 'number']])]])
  );
});

describe('Python authored definitions', () => {
  it('queries assignment, annotated value, function and class definitions only for publishing', async () => {
    const source = [
      'value = 21.0',
      'annotated: int = 2',
      'annotation_only: int',
      'def build():',
      '    return value',
      'class Widget:',
      '    pass',
      'private = 3',
      '__all__ = ["value", "annotated", "annotation_only", "build", "Widget", "value", "missing"]',
      ''
    ].join('\n');
    const cells = [pythonCell('producer', source)];
    const checker = await readChecker();
    const query = vi.spyOn(Workspace.prototype, 'gotoDefinition');
    try {
      const types = await checker.check(cells);
      expect(types.get('producer')?.get('value')).toBe('number');
      expect(query).not.toHaveBeenCalled();
      const definitions = await checker.readDefinitions(cells);
      expect(definitions).toEqual(
        new Map([
          [
            'producer',
            new Map([
              ['value', definitionSpan(source, 'value =', 'value')],
              ['annotated', definitionSpan(source, 'annotated:', 'annotated')],
              ['annotation_only', definitionSpan(source, 'annotation_only:', 'annotation_only')],
              ['build', definitionSpan(source, 'build(', 'build')],
              ['Widget', definitionSpan(source, 'Widget:', 'Widget')]
            ])
          ]
        ])
      );
      const queryCount = query.mock.calls.length;
      expect(await checker.readDefinitions(cells)).toEqual(definitions);
      expect(query.mock.calls).toHaveLength(queryCount);
    } finally {
      query.mockRestore();
    }
  });

  it('uses authored UTF-16 offsets after astral characters and CRLF line endings', async () => {
    const source = 'prefix = "😀"\r\nprefix = "😀"; value = 21.0\r\n__all__ = ["value"]\r\n';
    const checker = await readChecker();
    const definitions = await checker.readDefinitions([pythonCell('astral', source)]);
    const span = definitionSpan(source, 'value =', 'value');
    expect(definitions).toEqual(new Map([['astral', new Map([['value', span]])]]));
    expect(source.slice(span.from, span.to)).toBe('value');
  });

  it('omits imported aliases that native navigation follows outside their owning cell', async () => {
    const checker = await readChecker();
    const producer = pythonCell('producer', 'value = 1\n__all__ = ["value"]\n');
    const consumer = pythonCell(
      'consumer',
      [
        'from cell.producer import value as alias',
        'from cell.producer import value',
        'from math import pi as external_alias',
        'import math as module_alias',
        '__all__ = ["alias", "value", "external_alias", "module_alias"]',
        ''
      ].join('\n')
    );
    expect(await checker.readDefinitions([producer, consumer])).toEqual(
      new Map([['producer', new Map([['value', {from: 0, to: 5}]])]])
    );
  });

  it('omits reassigned, ambiguous and unresolved selections without using marker strings', async () => {
    const checker = await readChecker();
    const cells = [
      pythonCell('reassigned', 'value = 1\nvalue = 2\n__all__ = ["value"]\n'),
      pythonCell('conditional', 'if unknown:\n    value = 1\nelse:\n    value = 2\n__all__ = ["value"]\n'),
      pythonCell('mixed', 'from math import pi as value\nvalue = 2\n__all__ = ["value"]\n'),
      pythonCell('missing', '__all__ = ["value"]\n'),
      pythonCell('unresolved-alias', 'from missing_package import value as alias\n__all__ = ["alias"]\n'),
      pythonCell('unshared', 'value = 1\n'),
      pythonCell('later-marker', '__all__ = []\nvalue = 1\n__all__ = ["value"]\n')
    ];
    expect(await checker.readDefinitions(cells)).toEqual(new Map());
  });

  it('invalidates plain cached spans after source, order, name and membership changes', async () => {
    const checker = await readChecker();
    const first = pythonCell('first', 'value = 1\n__all__ = ["value"]\n');
    const second = pythonCell('second', 'other = 2\n__all__ = ["other"]\n');
    const initial = await checker.readDefinitions([first, second]);
    expect(initial).toEqual(
      new Map([
        ['first', new Map([['value', {from: 0, to: 5}]])],
        ['second', new Map([['other', {from: 0, to: 5}]])]
      ])
    );
    const changed = pythonCell('first', '# 😀\r\nvalue = 3\r\n__all__ = ["value"]\r\n');
    const changedSpan = definitionSpan(changed.source, 'value =', 'value');
    expect(await checker.readDefinitions([changed, second])).toEqual(
      new Map([
        ['first', new Map([['value', changedSpan]])],
        ['second', new Map([['other', {from: 0, to: 5}]])]
      ])
    );
    expect(await checker.readDefinitions([second, changed])).toEqual(
      new Map([
        ['second', new Map([['other', {from: 0, to: 5}]])],
        ['first', new Map([['value', changedSpan]])]
      ])
    );
    const renamed = {...changed, name: 'renamed'};
    expect(await checker.readDefinitions([second, renamed])).toEqual(
      new Map([
        ['second', new Map([['other', {from: 0, to: 5}]])],
        ['renamed', new Map([['value', changedSpan]])]
      ])
    );
    expect(await checker.readDefinitions([renamed])).toEqual(
      new Map([['renamed', new Map([['value', changedSpan]])]])
    );
    expect(await checker.readDefinitions([])).toEqual(new Map());
    expect(await checker.readDefinitions([first])).toEqual(
      new Map([['first', new Map([['value', {from: 0, to: 5}]])]])
    );
    expect(initial.get('first')?.get('value')).toEqual({from: 0, to: 5});
  });
});

async function readChecker(): Promise<PythonChecker> {
  return loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
}

function pythonCell(name: string, source: string): Cell {
  return {...FIELDS, name, source, language: 'py'};
}

function definitionSpan(source: string, binding: string, name: string): CellSpan {
  const from = source.indexOf(binding);
  if (from < 0) {
    throw new Error(`Missing test binding: ${binding}`);
  }
  return {from, to: from + name.length};
}
