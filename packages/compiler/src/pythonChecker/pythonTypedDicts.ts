import {parsePythonDataType} from '#/pythonChecker/pythonTypes.ts';
import type {
  NamedPythonTypeReader,
  PythonDataField,
  PythonDataType,
  PythonTypedDict
} from '#/types/python.ts';

/*
 * Constants.
 */

/**
 * `class Name(TypedDict):` and its indented body, at the start of a line. Only a total class whose one
 * base is `TypedDict` itself matches, so `total=False`, a generic class and a subclass stay untyped.
 */
const TYPED_DICT_PATTERN =
  /^class\s+([A-Za-z_]\w*)\s*\(\s*(?:typing\.)?TypedDict\s*\)\s*:[^\n]*\n((?:[ \t]+[^\n]*(?:\n|$)|[ \t]*(?:\n|$))+)/gm;

/**
 * A field in a `TypedDict`'s body, `name: annotation`, with any trailing comment. Its name is always an
 * ASCII identifier.
 */
const FIELD_PATTERN = /^[ \t]+([A-Za-z_]\w*)\s*:\s*([^#\n]+?)\s*(?:#[^\n]*)?$/gm;

/** A field a reader may find missing, which an object type would wrongly promise. */
const OPTIONAL_FIELD_PATTERN = /\b(?:Not)?Required\b/;

/**
 * Each total `TypedDict` class the source declares in the class form, with its field names in order. A
 * class with a `Required` or `NotRequired` field, a field declared twice, which TypeScript refuses, or
 * no fields is left out.
 */
export function listTypedDicts(
  source: string
): readonly {readonly name: string; readonly fields: readonly string[]}[] {
  return [...source.matchAll(TYPED_DICT_PATTERN)].flatMap(([, name, body]) => {
    if (name === undefined || body === undefined) {
      return [];
    }
    const fields = [...body.matchAll(FIELD_PATTERN)];
    const names = fields.map(([, field = '']) => field);
    if (
      fields.length === 0 ||
      new Set(names).size !== names.length ||
      fields.some(([, , annotation = '']) => OPTIONAL_FIELD_PATTERN.test(annotation))
    ) {
      return [];
    }
    return [{name, fields: names}];
  });
}

/**
 * Reads a `TypedDict`'s name, as ty reveals it in a cell's source, as the class's object type, from each
 * field's type as ty reveals it. A name reads as the class its own cell declares, or else as the one
 * class another cell shares under that name. Two candidates, a field ty can't type, and a cycle back to
 * a class being read have no type, and leave each class they reach untyped.
 */
export function createTypedDictReader(
  typedDicts: readonly PythonTypedDict[],
  revealedByLine: ReadonlyMap<number, string>
): (sourcePath: string) => NamedPythonTypeReader {
  // A class that fails inside a cycle lies on that cycle, so it fails from any start, and caching holds.
  const read = new Map<PythonTypedDict, PythonDataType | undefined>();
  const reading = new Set<PythonTypedDict>();
  const readIn =
    (sourcePath: string): NamedPythonTypeReader =>
    name => {
      const typedDict = findTypedDict(typedDicts, sourcePath, name);
      if (typedDict === undefined || reading.has(typedDict)) {
        return undefined;
      }
      if (read.has(typedDict)) {
        return read.get(typedDict);
      }
      reading.add(typedDict);
      const readOwn = readIn(typedDict.sourcePath);
      const fields = typedDict.fields.map(field => readField(field, revealedByLine, readOwn));
      reading.delete(typedDict);
      if (!fields.every(field => field !== undefined)) {
        read.set(typedDict, undefined);
        return undefined;
      }
      const type: PythonDataType = {kind: 'object', sourcePath: typedDict.sourcePath, fields};
      read.set(typedDict, type);
      return type;
    };
  return readIn;
}

/*
 * Helpers.
 */

function findTypedDict(
  typedDicts: readonly PythonTypedDict[],
  sourcePath: string,
  name: string
): PythonTypedDict | undefined {
  const named = typedDicts.filter(typedDict => typedDict.name === name);
  const own = named.filter(typedDict => typedDict.sourcePath === sourcePath);
  const candidates = own.length > 0 ? own : named.filter(typedDict => typedDict.isShared);
  return candidates.length === 1 ? candidates[0] : undefined;
}

function readField(
  field: PythonTypedDict['fields'][number],
  revealedByLine: ReadonlyMap<number, string>,
  readNamed: NamedPythonTypeReader
): PythonDataField | undefined {
  const revealed = revealedByLine.get(field.line);
  if (revealed === undefined) {
    return undefined;
  }
  const type = parsePythonDataType(revealed, readNamed);
  if (type === undefined) {
    return undefined;
  }
  return {name: field.name, type};
}
