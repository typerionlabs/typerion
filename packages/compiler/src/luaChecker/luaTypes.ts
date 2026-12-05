/*
 * Types.
 */

/** `numeric` may be an unsafe integer, while `number` is a known JavaScript number. */
export type LuaType =
  | {
      kind:
        | 'nil'
        | 'boolean'
        | 'string'
        | 'number'
        | 'numeric'
        | 'integer'
        | 'bigint'
        | 'unknown'
        | 'function';
    }
  | {kind: 'union'; members: readonly LuaType[]}
  | {kind: 'array'; element: LuaType}
  | {kind: 'record'; fields: readonly {name: string; type: LuaType; optional?: boolean}[]}
  | {kind: 'codec'; name: 'null' | 'date' | 'calendar' | 'bytes' | 'rows' | 'file'};

/*
 * Constants.
 */

const SCALAR_TYPES = {
  nil: 'null',
  boolean: 'boolean',
  // Match Python's ordinary scalar declarations despite rare runtime bigint/binary values.
  string: 'string',
  number: 'number',
  numeric: 'number',
  integer: 'number',
  bigint: 'bigint',
  unknown: 'unknown',
  function: 'unknown'
} as const;

const CODEC_TYPES = {
  null: 'null',
  date: 'Date | null',
  calendar: '(Date & Readonly<{__typerionCalendarDate: true}>)',
  bytes: 'Uint8Array',
  rows: 'Record<string, unknown>[]',
  file: 'File'
} as const;

/** Formats the analyzer's resolved data graph for the cross-language Value surface. */
export function formatLuaDataType(type: LuaType): string {
  return formatType(type, new Set<LuaType>());
}

/*
 * Helpers.
 */

function formatType(type: LuaType, active: Set<LuaType>): string {
  if (active.has(type)) {
    return 'unknown';
  }
  active.add(type);
  const result = formatActiveType(type, active);
  active.delete(type);
  return result;
}

function formatActiveType(type: LuaType, active: Set<LuaType>): string {
  switch (type.kind) {
    case 'codec':
      return CODEC_TYPES[type.name];
    case 'union':
      return formatUnion(type.members, active);
    case 'array':
      return formatArray(type.element, active);
    case 'record':
      return `{${type.fields.map(field => formatField(field, active)).join('; ')}}`;
    default:
      return SCALAR_TYPES[type.kind];
  }
}

function formatField(
  field: {readonly name: string; readonly type: LuaType; readonly optional?: boolean},
  active: Set<LuaType>
): string {
  const members = field.type.kind === 'union' ? field.type.members : [field.type];
  const present = members.filter(member => member.kind !== 'nil');
  const optional = field.optional === true || present.length !== members.length;
  const type = present.length === 0 ? 'never' : formatUnion(present, active);
  return `${JSON.stringify(field.name)}${optional ? '?' : ''}: ${type}`;
}

function formatUnion(types: readonly LuaType[], active: Set<LuaType>): string {
  const members = new Set(types.map(member => formatType(member, active)));
  return members.size === 0 || members.has('unknown') ? 'unknown' : [...members].join(' | ');
}

function formatArray(type: LuaType, active: Set<LuaType>): string {
  const element = formatType(type, active);
  // Lua's sparse numeric tables encode missing slots as null.
  return element === 'unknown' ? 'unknown[]' : `(${element} | null)[]`;
}
