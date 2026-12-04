import {resolveTypeScriptStub} from '#/pythonChecker/typeScriptStubs.ts';

type Field = {readonly name: string; readonly type: string; readonly optional: boolean};

/** Builds a Lua module from the declarations of a non-Lua cell or imported notebook. */
export function computeLuaCrossTypeStub(
  declarations: string,
  readModuleDeclarations: (specifier: string) => string | undefined
): {readonly source: string; readonly code: readonly string[]} {
  const {definitions, values, code} = resolveTypeScriptStub(
    declarations,
    readModuleDeclarations,
    new Map([['File', 'TyperionFile']])
  );
  const classes = readClasses(definitions);
  const fields = [...values].map(([name, type]) => ({name, type}));
  const variables = fields.flatMap((field, index) => [
    `---@type ${formatType(field.type, classes, new Set())}`,
    `local export_${index}`
  ]);
  const members = fields.map((field, index) => `  [${quoteLua(field.name)}] = export_${index},`);
  return {source: [...variables, 'return {', ...members, '}', ''].join('\n'), code};
}

function readClasses(lines: readonly string[]): ReadonlyMap<string, readonly Field[]> {
  const classes = new Map<string, readonly Field[]>();
  for (const [index, line] of lines.entries()) {
    const match = /^class (\w+)\(TypedDict\):$/.exec(line);
    if (match !== null) {
      const members = lines.slice(index + 1).slice(
        0,
        lines.slice(index + 1).findIndex(next => !next.startsWith('    '))
      );
      classes.set(match[1]!, members.flatMap(readIndentedField));
      continue;
    }
    const functional = /^(\w+) = TypedDict\("(?:[^"\\]|\\.)*", \{(.*)\}\)$/.exec(line);
    if (functional !== null) {
      classes.set(functional[1]!, splitTopLevel(functional[2]!, ',').flatMap(readDictionaryField));
    }
  }
  return classes;
}

function readIndentedField(line: string): readonly Field[] {
  const match = /^    (\w+): (.+)$/.exec(line);
  return match === null ? [] : [field(match[1]!, match[2]!)];
}

function readDictionaryField(text: string): readonly Field[] {
  const match = /^\s*("(?:[^"\\]|\\.)*")\s*:\s*(.+)$/.exec(text);
  return match === null ? [] : [field(JSON.parse(match[1]!) as string, match[2]!)];
}

function field(name: string, type: string): Field {
  const optional = /^NotRequired\[(.*)\]$/.exec(type);
  return {name, type: optional?.[1] ?? type, optional: optional !== null};
}

function formatType(
  type: string,
  classes: ReadonlyMap<string, readonly Field[]>,
  active: ReadonlySet<string>,
  position: 'array' | 'field' = 'field'
): string {
  const union = splitTopLevel(type, '|');
  if (union.length > 1) {
    return [...new Set(union.map(part => formatType(part.trim(), classes, active, position)))].join('|');
  }
  const primitive: Readonly<Record<string, string>> = {
    Any: 'any',
    str: 'string',
    float: 'number',
    int: 'integer',
    bool: 'boolean',
    None: position === 'array' ? 'LuaArrayNull' : 'nil',
    'datetime.datetime': 'TyperionValueDate',
    'datetime.date': 'LuaCalendarDate',
    'datetime.time': '{["__typerionTime"]: string}',
    bytes: 'TyperionValueBytes',
    TyperionFile: 'TyperionFile'
  };
  if (primitive[type] !== undefined) {
    return primitive[type];
  }
  const generic = /^(\w+)\[(.*)\]$/.exec(type);
  if (generic !== null) {
    return formatGenericType(generic[1]!, generic[2]!, classes, active);
  }
  const fields = classes.get(type);
  if (fields === undefined || active.has(type)) {
    return 'any';
  }
  const nested = new Set([...active, type]);
  return `{${fields.map(member => `[${quoteLua(member.name)}]${member.optional ? '?' : ''}: ${formatType(member.type, classes, nested)}`).join(', ')}}`;
}

function formatGenericType(
  name: string,
  text: string,
  classes: ReadonlyMap<string, readonly Field[]>,
  active: ReadonlySet<string>
): string {
  const args = splitTopLevel(text, ',').map(arg => arg.trim());
  switch (name) {
    case 'list':
    case 'set':
      return `(${formatType(args[0] ?? 'Any', classes, active, 'array')})[]`;
    case 'dict':
      return `table<${formatTypeArgument(args[0], classes, active)}, ${formatTypeArgument(args[1], classes, active)}>`;
    case 'Literal':
      return args.map(formatLiteral).join('|');
    case 'NotRequired':
      return formatTypeArgument(args[0], classes, active);
    default:
      return 'any';
  }
}

function formatTypeArgument(
  type: string | undefined,
  classes: ReadonlyMap<string, readonly Field[]>,
  active: ReadonlySet<string>
): string {
  return formatType(type ?? 'Any', classes, active);
}

function formatLiteral(value: string): string {
  if (value === 'True') {
    return 'true';
  }
  if (value === 'False') {
    return 'false';
  }
  return value;
}

function quoteLua(value: string): string {
  return JSON.stringify(value).replace(
    /\\u00([0-9a-f]{2})/g,
    (_, hex: string) => `\\${Number.parseInt(hex, 16).toString().padStart(3, '0')}`
  );
}

/** Splits Python stub type expressions without splitting nested or quoted values. */
function splitTopLevel(text: string, separator: string): readonly string[] {
  const parts: string[] = [];
  const state = {start: 0, depth: 0, quote: '', escaped: false};
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (state.quote !== '') {
      updateQuotedState(state, character);
    } else if (character === '"' || character === "'") {
      state.quote = character;
    } else if ('([{'.includes(character)) {
      state.depth += 1;
    } else if (')]}'.includes(character)) {
      state.depth -= 1;
    } else if (character === separator && state.depth === 0) {
      parts.push(text.slice(state.start, index));
      state.start = index + 1;
    }
  }
  parts.push(text.slice(state.start));
  return parts;
}

function updateQuotedState(state: {quote: string; escaped: boolean}, character: string): void {
  if (state.escaped) {
    state.escaped = false;
  } else if (character === '\\') {
    state.escaped = true;
  } else if (character === state.quote) {
    state.quote = '';
  }
}
