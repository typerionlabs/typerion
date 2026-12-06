import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {describe, expect, it, vi} from 'vite-plus/test';

import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import {computeTypeScriptStub} from '#/pythonChecker/typeScriptStubs.ts';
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

it('accepts the runtime display global without replacing an authored display binding', async () => {
  const checker = await readChecker();
  const ordinary = pythonCell('ordinary', 'figure: object = object()\ndisplay(figure)\n');
  expect(await checker.readProblems([ordinary])).toEqual([]);
  const authored = pythonCell(
    'authored',
    'def display(value: int) -> None:\n    pass\ndisplay("wrong type")\n'
  );
  expect(await checker.readProblems([authored])).toContainEqual(
    expect.objectContaining({cell: 'authored', code: 'ty-invalid-argument-type'})
  );
});

it('uses opaque package inference only for the recovered cell', async () => {
  const source = 'import depth_package\nvalue: int = depth_package.value\n__all__ = ["value"]';
  const cells = [pythonCell('deep', source), pythonCell('neighbor', source)];
  const packages = new Map([['depth_package/__init__.pyi', 'value: str\n']]);
  const ordinary = await readChecker();
  expect((await ordinary.readProblems(cells, packages)).map(problem => problem.cell)).toEqual([
    'deep',
    'neighbor'
  ]);
  const recovered = await loadPythonChecker(
    await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)),
    {deep: 'opaque'}
  );
  expect((await recovered.readProblems(cells, packages)).map(problem => problem.cell)).toEqual(['neighbor']);
});

it('keeps unavailable-cell exports opaque without losing neighboring type errors and definitions', async () => {
  const cells = [
    pythonCell('deep', 'value = 42\n__all__ = ["value"]'),
    pythonCell('neighbor', 'from cell.deep import value\nother: int = "wrong"\n__all__ = ["other"]')
  ];
  const recovered = await loadPythonChecker(
    await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)),
    {deep: 'unavailable'}
  );
  expect(
    (await recovered.readProblems(cells)).map(({cell, code, severity}) => ({cell, code, severity}))
  ).toEqual([
    {cell: 'neighbor', code: 'ty-invalid-assignment', severity: 'error'},
    {cell: 'deep', code: 'ty-check-unavailable', severity: 'info'}
  ]);
  const definitions = await recovered.readDefinitions(cells);
  expect(definitions.has('deep')).toBe(false);
  expect(definitions.get('neighbor')?.get('other')).toEqual({
    from: cells[1]!.source.indexOf('other:'),
    to: cells[1]!.source.indexOf('other:') + 'other'.length
  });
});

it('checks wide string data without losing finite record keys or small enums', async () => {
  const keys = Array.from({length: 365}, (_, index) => `day-${index}`);
  const {stub, code} = computeTypeScriptStub(
    [
      `type Day = ${keys.map(key => JSON.stringify(key)).join(' | ')};`,
      'export declare const rows: readonly {day: Day; high: number; kind: "wet" | "clear"}[];',
      'export declare const byDay: Record<Day, number>;'
    ].join('\n'),
    () => undefined
  );
  const stubs = new Map([['cell.weather', {stub, code}]]);
  const checker = await readChecker();
  const cells = [
    pythonCell(
      'consumer',
      [
        'from typing import Literal',
        'from cell.weather import rows, byDay',
        'values = [{"day": row["day"], "high": row["high"]} for row in rows]',
        'first: float = byDay["day-0"]',
        'last: float = byDay["day-364"]',
        'bad_key = byDay["missing"]',
        'bad_day: int = rows[0]["day"]',
        'bad_kind: Literal["snow"] = rows[0]["kind"]',
        '__all__ = ["values"]'
      ].join('\n')
    )
  ];
  expect(
    (await checker.readProblems(cells, undefined, undefined, stubs)).map(problem => problem.code)
  ).toEqual(['ty-invalid-key', 'ty-invalid-assignment', 'ty-invalid-assignment']);
});

it('replaces notebook-magic syntax cascades with a removable line and preserves ordinary Python', async () => {
  const checker = await readChecker();
  const sources = [
    '%matplotlib inline\nimport math',
    '%%time\nprint(1)',
    '# 😀\r\n!pip install pandas\r\nimport math'
  ];
  for (const source of sources) {
    const problems = await checker.readProblems([pythonCell('migrated', source)]);
    expect(problems.map(problem => problem.code)).toEqual(['py-notebook-magic']);
    expect(problems[0]?.message).toContain('import packages by name');
    const fix = problems[0]?.fixes?.[0];
    if (fix?.kind !== 'edit') {
      throw new Error('A notebook magic needs a source edit.');
    }
    const fixed = fix.edits
      .toSorted((left, right) => right.from - left.from)
      .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
    expect(await checker.readProblems([pythonCell('migrated', fixed)])).toEqual([]);
    expect(fixed).toContain(source.includes('print(1)') ? 'print(1)' : 'import math');
  }
  expect(
    await checker.readProblems([
      pythonCell(
        'ordinary',
        'text = """\n%matplotlib inline\n!pip install pandas\n"""\nvalue = (5\n % 2)\nprint(text, value)'
      )
    ])
  ).toEqual([]);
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
      pythonCell('unshared', 'value = 1\n')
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

it('reads installed package sources, relative imports and package stubs through native ty', async () => {
  const checker = await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
  const cells = [
    pythonCell('producer', 'from captions import caption\nvalue = caption()\n__all__ = ["value"]'),
    pythonCell('consumer', 'from cell.producer import value\nlabel = value\n__all__ = ["label"]')
  ];
  const sources = new Map([
    ['captions/__init__.py', 'from .api import caption as caption\n'],
    ['captions/api.py', 'def caption():\n    return 1\n'],
    ['captions/api.pyi', 'from words import Word\ndef caption() -> Word: ...\n'],
    ['words.py', 'from typing import TypeAlias\nWord: TypeAlias = str\n']
  ]);

  expect(await checker.check(cells, sources)).toEqual(
    new Map([
      ['producer', new Map([['value', 'string']])],
      ['consumer', new Map([['label', 'string']])]
    ])
  );
});

it('retires changed and removed installed sources even when the caller reuses its map', async () => {
  const checker = await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
  const cells = [
    pythonCell('producer', 'from captions import caption\nvalue = caption()\n__all__ = ["value"]')
  ];
  const sources = new Map([['captions.py', 'def caption() -> str:\n    return "hello"\n']]);

  const original = await checker.check(cells, sources);
  expect(original.get('producer')?.get('value')).toBe('string');
  expect(await checker.check(cells, sources)).toBe(original);

  sources.set('captions.py', 'def caption() -> bool:\n    return True\n');
  expect((await checker.check(cells, sources)).get('producer')?.get('value')).toBe('boolean');

  sources.clear();
  expect((await checker.check(cells, sources)).get('producer')?.get('value')).toBeUndefined();
  expect(original.get('producer')?.get('value')).toBe('string');
});

it('shares the package-aware project cache between types and authored definitions', async () => {
  const checker = await readChecker();
  const source = 'from captions import caption\nvalue = caption()\n__all__ = ["value"]\n';
  const cells = [pythonCell('producer', source)];
  const sources = new Map([['captions.py', 'def caption() -> str:\n    return "hello"\n']]);

  const definitions = await checker.readDefinitions(cells, sources);
  expect(definitions).toEqual(
    new Map([['producer', new Map([['value', definitionSpan(source, 'value =', 'value')]])]])
  );
  expect((await checker.check(cells, sources)).get('producer')?.get('value')).toBe('string');
  expect(await checker.readDefinitions(cells, sources)).toBe(definitions);

  sources.set('captions.py', 'def caption() -> bool:\n    return True\n');
  expect((await checker.check(cells, sources)).get('producer')?.get('value')).toBe('boolean');
  const changed = await checker.readDefinitions(cells, sources);
  expect(changed).toEqual(definitions);
  expect(changed).not.toBe(definitions);
  expect(await checker.readDefinitions(cells, sources)).toBe(changed);
});

it('keeps generated cell modules and private type queries ahead of wheel modules', async () => {
  const checker = await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
  const cells = [
    pythonCell('producer', 'value = "notebook"\n__all__ = ["value"]'),
    pythonCell('consumer', 'from cell.producer import value\nlabel = value\n__all__ = ["label"]')
  ];
  const sources = new Map([
    ['_cell/__init__.py', ''],
    ['_cell/_source_0.py', 'value = False\n'],
    ['cell/__init__.py', ''],
    ['cell/producer.pyi', 'value: bool\n'],
    ['_shared_types.py', 'raise RuntimeError("wheel query")\n'],
    ['_shared_type_owners.py', 'raise RuntimeError("wheel ownership")\n']
  ]);

  expect(await checker.check(cells, sources)).toEqual(
    new Map([
      ['producer', new Map([['value', 'string']])],
      ['consumer', new Map([['label', 'string']])]
    ])
  );
});

it('does not mistake a wheel-owned class for a native builtin with the same display name', async () => {
  const checker = await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
  const cells = [
    pythonCell(
      'producer',
      'from captions import caption, forged\nvalue = caption()\nunsafe = forged()\n__all__ = ["value", "unsafe"]'
    )
  ];
  const sources = new Map([
    [
      'captions.py',
      'import builtins\nclass str:\n    pass\ndef caption() -> builtins.str:\n    return "hello"\ndef forged() -> str:\n    return str()\n'
    ]
  ]);

  expect(await checker.check(cells, sources)).toEqual(
    new Map([['producer', new Map([['value', 'string']])]])
  );
});

describe('Python TypedDict shares', () => {
  const PLANET = [
    'from typing import TypedDict',
    'class Planet(TypedDict):',
    '    name: str',
    '    au: float',
    '    moons: int',
    '    ringed: bool',
    '    tags: list[str]',
    'earth: Planet = {"name": "Earth", "au": 1.0, "moons": 1, "ringed": False, "tags": []}'
  ].join('\n');
  const PLANET_TYPE = `{name: string; au: number; moons: number; ringed: boolean; tags: string[]}`;

  it('types a value of a shared total TypedDict as its fields, in order, and leaves the class untyped', async () => {
    const checker = await readChecker();
    const cells = [pythonCell('planets', `${PLANET}\n__all__ = ["Planet", "earth"]`)];

    expect(await checker.check(cells)).toEqual(new Map([['planets', new Map([['earth', PLANET_TYPE]])]]));
  });

  it('types a shared value by an unshared TypedDict of its own cell', async () => {
    const checker = await readChecker();

    expect(await checker.check([pythonCell('planets', `${PLANET}\n__all__ = ["earth"]`)])).toEqual(
      new Map([['planets', new Map([['earth', PLANET_TYPE]])]])
    );
  });

  it('nests an unshared TypedDict inside a shared one', async () => {
    const checker = await readChecker();
    const source = [
      PLANET,
      'class System(TypedDict):',
      '    host: str',
      '    main: Planet',
      'sun: System = {"host": "Sun", "main": earth}',
      '__all__ = ["System", "sun"]'
    ].join('\n');

    expect(await checker.check([pythonCell('systems', source)])).toEqual(
      new Map([['systems', new Map([['sun', `{host: string; main: ${PLANET_TYPE}}`]])]])
    );
  });

  it('leaves a value whose TypedDict may be None untyped, as it does a list that may be None', async () => {
    const checker = await readChecker();
    const source = [
      PLANET,
      'maybe: Planet | None = None',
      'names: list[str] | None = None',
      '__all__ = ["Planet", "earth", "maybe", "names"]'
    ].join('\n');

    expect(await checker.check([pythonCell('planets', source)])).toEqual(
      new Map([['planets', new Map([['earth', PLANET_TYPE]])]])
    );
  });

  it('nests a field typed as another shared TypedDict, across cells', async () => {
    const checker = await readChecker();
    const cells = [
      pythonCell('planets', `${PLANET}\n__all__ = ["Planet", "earth"]`),
      pythonCell(
        'systems',
        [
          'from typing import TypedDict',
          'from cell.planets import Planet, earth',
          'class System(TypedDict):',
          '    host: str',
          '    planets: list[Planet]',
          'sun: System = {"host": "Sun", "planets": [earth]}',
          '__all__ = ["System", "sun"]'
        ].join('\n')
      )
    ];

    const types = await checker.check(cells);

    expect(types.get('systems')).toEqual(new Map([['sun', `{host: string; planets: ${PLANET_TYPE}[]}`]]));
  });

  it('keeps fields named for TypeScript reserved words', async () => {
    const checker = await readChecker();
    const source = [
      'from typing import TypedDict',
      'class Choice(TypedDict):',
      '    default: str',
      '    delete: bool',
      'choice: Choice = {"default": "milo", "delete": False}',
      '__all__ = ["Choice", "choice"]'
    ].join('\n');

    expect(await checker.check([pythonCell('choices', source)])).toEqual(
      new Map([['choices', new Map([['choice', '{default: string; delete: boolean}']])]])
    );
  });

  it.each([
    {
      label: 'total=False',
      source: 'class Shape(TypedDict, total=False):\n    size: int\nvalue: Shape = {"size": 1}'
    },
    {
      label: 'a NotRequired field',
      source: 'class Shape(TypedDict):\n    size: NotRequired[int]\nvalue: Shape = {"size": 1}'
    },
    {
      label: 'a field the type parser refuses',
      source:
        'class Shape(TypedDict):\n    size: int\n    sides: set[int]\nvalue: Shape = {"size": 1, "sides": set()}'
    },
    {
      label: 'a field of an authored class named date',
      source:
        'class date:\n    pass\nclass Shape(TypedDict):\n    when: date\nvalue: Shape = {"when": date()}'
    },
    {
      label: 'a dataclass',
      source: '@dataclass\nclass Shape:\n    size: int\nvalue = Shape(size=1)'
    },
    {
      label: 'a subclass of a TypedDict',
      source:
        'class Base(TypedDict):\n    size: int\nclass Shape(Base):\n    sides: int\nvalue: Shape = {"size": 1, "sides": 3}'
    },
    {
      label: 'a self-referencing TypedDict',
      source: 'class Shape(TypedDict):\n    inner: "Shape | None"\nvalue: Shape = {"inner": None}'
    },
    {
      label: 'mutually recursive TypedDicts',
      source: [
        'class Shape(TypedDict):',
        '    other: "Other | None"',
        'class Other(TypedDict):',
        '    shape: Shape | None',
        'value: Shape = {"other": None}'
      ].join('\n')
    }
  ])('leaves a value untyped for $label', async ({source}) => {
    const checker = await readChecker();
    const header = 'from dataclasses import dataclass\nfrom typing import NotRequired, TypedDict';
    const shared = '__all__ = ["Base", "Other", "Shape", "value"]';

    expect(await checker.check([pythonCell('shapes', `${header}\n${source}\n${shared}`)])).toEqual(new Map());
  });

  it('reads a TypedDict name as the class of the cell that declares it, shared or not', async () => {
    const checker = await readChecker();
    const cells = [
      pythonCell(
        'others',
        'from typing import TypedDict\nclass Planet(TypedDict):\n    name: int\npluto: Planet = {"name": 9}\n__all__ = ["Planet", "pluto"]'
      ),
      pythonCell('planets', `${PLANET}\n__all__ = ["earth"]`)
    ];

    expect(await checker.check(cells)).toEqual(
      new Map([
        ['others', new Map([['pluto', '{name: number}']])],
        ['planets', new Map([['earth', PLANET_TYPE]])]
      ])
    );
  });

  it('never types a value in one cell by an unshared TypedDict of another', async () => {
    const checker = await readChecker();
    const cells = [
      pythonCell('planets', `${PLANET}\n__all__ = ["earth"]`),
      pythonCell('widgets', 'class Planet:\n    name: str = "Mars"\nmars = Planet()\n__all__ = ["mars"]')
    ];

    expect(await checker.check(cells)).toEqual(new Map([['planets', new Map([['earth', PLANET_TYPE]])]]));
  });
});
