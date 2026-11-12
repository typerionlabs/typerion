import {describe, expect, it} from 'vite-plus/test';

import {createTypedDictReader, listTypedDicts} from '#/pythonChecker/pythonTypedDicts.ts';
import type {PythonDataType} from '#/types/python.ts';

/*
 * Constants.
 */

const STRING: PythonDataType = {kind: 'scalar', typescript: 'string', origin: 'builtins'};
const NONE: PythonDataType = {kind: 'scalar', typescript: 'null', origin: 'types'};

/*
 * Tests.
 */

describe('listTypedDicts', () => {
  it('reads each class-form TypedDict with its field names in order', () => {
    const source = [
      'import typing',
      'class Planet(TypedDict):',
      '    """A planet."""',
      '    name: str  # shown',
      '    au: float',
      '',
      'class System(typing.TypedDict):',
      '    host: str',
      'value = 1'
    ].join('\n');

    expect(listTypedDicts(source)).toEqual([
      {name: 'Planet', fields: ['name', 'au']},
      {name: 'System', fields: ['host']}
    ]);
  });

  it.each([
    ['total=False', 'class Shape(TypedDict, total=False):\n    size: int'],
    ['a Required field', 'class Shape(TypedDict):\n    size: Required[int]'],
    ['a NotRequired field', 'class Shape(TypedDict):\n    size: int\n    sides: NotRequired[int]'],
    ['a subclass', 'class Shape(Base):\n    size: int'],
    ['a generic class', 'class Shape[T](TypedDict):\n    size: T'],
    ['the functional form', 'Shape = TypedDict("Shape", {"size": int})'],
    ['a field declared twice', 'class Shape(TypedDict):\n    size: int\n    size: str'],
    ['no fields', 'class Shape(TypedDict):\n    pass']
  ])('leaves out %s', (_label, source) => {
    expect(listTypedDicts(source)).toEqual([]);
  });
});

describe('createTypedDictReader', () => {
  it('reads a field typed as another TypedDict of its own cell, shared or not', () => {
    const readIn = createTypedDictReader(
      [
        {name: 'Planet', sourcePath: '/a.py', isShared: false, fields: [{name: 'name', line: 1}]},
        {name: 'System', sourcePath: '/a.py', isShared: true, fields: [{name: 'main', line: 2}]}
      ],
      new Map([
        [1, 'str'],
        [2, 'Planet | None']
      ])
    );
    const planet: PythonDataType = {
      kind: 'object',
      sourcePath: '/a.py',
      fields: [{name: 'name', type: STRING}]
    };

    expect(readIn('/b.py')('System')).toEqual({
      kind: 'object',
      sourcePath: '/a.py',
      fields: [{name: 'main', type: {kind: 'union', members: [planet, NONE]}}]
    });
  });

  it('reads a name as its own cell class first, and another cell class only when shared', () => {
    const readIn = createTypedDictReader(
      [
        {name: 'Planet', sourcePath: '/a.py', isShared: false, fields: [{name: 'name', line: 1}]},
        {name: 'Planet', sourcePath: '/b.py', isShared: false, fields: [{name: 'name', line: 2}]},
        {name: 'Moon', sourcePath: '/a.py', isShared: false, fields: [{name: 'name', line: 1}]}
      ],
      new Map([
        [1, 'str'],
        [2, 'None']
      ])
    );

    expect([readIn('/a.py')('Planet'), readIn('/b.py')('Planet'), readIn('/b.py')('Moon')]).toEqual([
      {kind: 'object', sourcePath: '/a.py', fields: [{name: 'name', type: STRING}]},
      {kind: 'object', sourcePath: '/b.py', fields: [{name: 'name', type: NONE}]},
      undefined
    ]);
  });

  it('stops at a cycle, leaving every class on it untyped', () => {
    const readIn = createTypedDictReader(
      [
        {name: 'Node', sourcePath: '/a.py', isShared: true, fields: [{name: 'next', line: 1}]},
        {name: 'Left', sourcePath: '/a.py', isShared: true, fields: [{name: 'right', line: 2}]},
        {name: 'Right', sourcePath: '/a.py', isShared: false, fields: [{name: 'left', line: 3}]}
      ],
      new Map([
        [1, 'Node | None'],
        [2, 'list[Right]'],
        [3, 'Left']
      ])
    );
    const readNamed = readIn('/a.py');

    expect([readNamed('Node'), readNamed('Left'), readNamed('Right')]).toEqual([
      undefined,
      undefined,
      undefined
    ]);
  });

  it('leaves a class untyped when a field has no reveal or its name has two candidates', () => {
    const readIn = createTypedDictReader(
      [
        {name: 'Planet', sourcePath: '/a.py', isShared: true, fields: [{name: 'name', line: 1}]},
        {name: 'Planet', sourcePath: '/b.py', isShared: true, fields: [{name: 'name', line: 1}]},
        {name: 'Moon', sourcePath: '/a.py', isShared: true, fields: [{name: 'name', line: 2}]}
      ],
      new Map([[1, 'str']])
    );

    expect([readIn('/c.py')('Planet'), readIn('/a.py')('Moon')]).toEqual([undefined, undefined]);
  });
});
