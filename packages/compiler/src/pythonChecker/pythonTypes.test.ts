import {describe, expect, it} from 'vite-plus/test';

import {formatPythonDataType, parsePythonDataType} from '#/pythonChecker/pythonTypes.ts';
import type {PythonDataType} from '#/types/python.ts';

describe('Python checked data types', () => {
  it.each([
    ['int', 'number | bigint | boolean'],
    ['float', 'number'],
    ['float*', 'number'],
    ['str', 'string'],
    ['bool', 'boolean'],
    ['None', 'null'],
    ['bytes', 'Uint8Array'],
    ['datetime.date', 'Date'],
    ['datetime', 'Date'],
    ['Literal[1, -2, 3]', 'number'],
    ['Literal[9007199254740991, -9007199254740991]', 'number'],
    ['Literal[9007199254740992, -9007199254740992]', 'bigint'],
    ['Literal[9007199254740993, 1]', 'bigint | number'],
    ['list[Literal[9007199254740993]]', 'bigint[]'],
    ['Literal[True, False]', 'boolean'],
    ['Literal["Any", "a]|b", "Unknown"]', 'string'],
    ["Literal['can\\'t', 'x,y']", 'string'],
    ['Literal[1, "one", None]', 'number | string | null'],
    ['int | float', 'number | bigint | boolean'],
    ['str | None', 'string | null'],
    ['typing.Optional[list[int]]', '(number | bigint | boolean)[] | null'],
    ['list[int | None]', '(number | bigint | boolean | null)[]'],
    ['list[float | None]', '(number | null)[]'],
    ['list[Literal[1, 2]]', 'number[]'],
    ['dict[str, list[int]]', 'Record<string, (number | bigint | boolean)[]>'],
    ['dict[int, str]', 'Record<string, string>'],
    ['dict[str, float*]', 'Record<string, number>'],
    ['dict[str, int] | None', 'Record<string, number | bigint | boolean> | null'],
    ['tuple[int, str | None]', '[number | bigint | boolean, string | null]'],
    ['tuple[str, ...]', 'string[]'],
    ['tuple[()]', '[]'],
    ['typing.Union[int, str]', 'number | bigint | boolean | string'],
    ['Optional[None]', 'null']
  ])('translates %s as %s', (python, typescript) => {
    const type = parsePythonDataType(python);
    expect(type === undefined ? undefined : formatPythonDataType(type)).toBe(typescript);
  });

  it.each([
    'Any',
    'Unknown',
    'object',
    'complex',
    'complex*',
    'DataFrame',
    'MyClass',
    'list[Unknown]',
    'dict[str, Any]',
    'str | Unknown',
    'list[DataFrame]',
    'Literal[Color.RED]',
    'Literal[b"binary"]',
    'def function() -> int',
    '(int) -> str',
    'type[int]',
    "<module 'math'>",
    'set[int]',
    'Iterable[int]',
    'Sequence[int]',
    'typing.MutableSequence[str]',
    'Mapping[str, float]',
    'collections.abc.Mapping[str, float*]',
    'MutableMapping[str, int]',
    'dict[tuple[int, int], str]',
    'constructor',
    'toString',
    '__proto__',
    'constructor[int]',
    'toString[str]',
    'list[int, str]',
    'dict[str]',
    'Optional[int, str]',
    'tuple[int, ..., str]',
    'list[int',
    'int]',
    'int |',
    'list[]',
    'Literal["unclosed]',
    'Literal[1,]',
    'tuple[int,,str]',
    'Union[int]',
    'dict[str, str] | unsupported'
  ])('leaves %s untyped rather than guessing', python => {
    expect(parsePythonDataType(python)).toBeUndefined();
  });

  it('reads a class name through the named reader, after the scalars, and formats its fields in order', () => {
    const planet: PythonDataType = {
      kind: 'object',
      sourcePath: '/notebook/_cell/_source_0.py',
      fields: [
        {name: 'name', type: {kind: 'scalar', typescript: 'string', origin: 'builtins'}},
        {name: 'default', type: {kind: 'scalar', typescript: 'null', origin: 'types'}}
      ]
    };
    const readNamed = (name: string): PythonDataType | undefined =>
      name === 'Planet' || name === 'str' ? planet : undefined;
    const type = parsePythonDataType('list[Planet] | dict[str, Planet] | str', readNamed);

    expect(type === undefined ? undefined : formatPythonDataType(type)).toBe(
      '{name: string; default: null}[] | Record<string, {name: string; default: null}> | string'
    );
    expect(parsePythonDataType('Moon', readNamed)).toBeUndefined();
  });
});
