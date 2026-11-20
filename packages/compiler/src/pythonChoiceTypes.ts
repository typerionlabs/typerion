/*
 * Constants.
 */

/** `day = choice(` or `day = ui.choice(`: a module-level name, with no hint, given a choice's value. */
const CHOICE_CALL_PATTERN = /^([A-Za-z_]\w*)\s*=\s*(?:[A-Za-z_]\w*\.)?(choice|multiselect)\s*\(/gm;

/** A choice's options, as a list literal or the name of one. */
const OPTIONS_PATTERN = /\boptions\s*=\s*(\[[^\]]*\]|[A-Za-z_]\w*)/;

/** A quoted string with no escapes, the only option a literal type can name. */
const STRING_LITERAL_PATTERN = /'([^'\\\n]*)'|"([^"\\\n]*)"/g;

/** What the checker reads each control's value as, which its options narrow. */
const WIDENED_TYPES: Readonly<Record<string, string>> = {choice: 'string', multiselect: 'string[]'};

/*
 * Helpers.
 */

/**
 * The checker's types for a Python cell's shares, with each `choice` or `multiselect` given the union of
 * its options, as `"Transit" | "Radial Velocity"`, so a TypeScript reader can check it exhaustively.
 * Options the source doesn't spell out as plain strings, a name bound more than once, or a type the
 * checker read otherwise leave the checker's type.
 */
export function narrowPythonChoiceTypes(
  source: string,
  types: ReadonlyMap<string, string>
): ReadonlyMap<string, string> {
  const narrowed = [...source.matchAll(CHOICE_CALL_PATTERN)].flatMap(match => {
    const [whole, name, control] = match;
    if (name === undefined || control === undefined || types.get(name) !== WIDENED_TYPES[control]) {
      return [];
    }
    if (countBindings(source, name) !== 1) {
      return [];
    }
    const options = readOptionsUnion(source, readCallArguments(source, match.index + whole.length));
    if (options === undefined) {
      return [];
    }
    return [[name, control === 'multiselect' ? `(${options})[]` : options] as const];
  });
  return narrowed.length === 0 ? types : new Map([...types, ...narrowed]);
}

/** A call's arguments, from just inside its opening bracket to its matching close. */
function readCallArguments(source: string, start: number): string {
  // `let` for the scan's bracket depth.
  let depth = 1;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    depth += character === '(' ? 1 : 0;
    depth -= character === ')' ? 1 : 0;
    if (depth === 0) {
      return source.slice(start, index);
    }
  }
  return source.slice(start);
}

/** A choice's options as a union of string literal types, from a list literal or a name bound to one. */
function readOptionsUnion(source: string, callArguments: string): string | undefined {
  const options = OPTIONS_PATTERN.exec(callArguments)?.[1];
  if (options === undefined) {
    return undefined;
  }
  const list = options.startsWith('[') ? options : readBoundList(source, options);
  if (list === undefined) {
    return undefined;
  }
  const inner = list.slice(1, -1);
  const values = [...inner.matchAll(STRING_LITERAL_PATTERN)].map(
    ([, single, double]) => single ?? double ?? ''
  );
  // Anything but quoted strings between the brackets, such as a number or a call, has no literal type.
  const isAllStrings = inner.replace(STRING_LITERAL_PATTERN, '').replace(/[\s,]/g, '') === '';
  if (values.length === 0 || !isAllStrings) {
    return undefined;
  }
  return [...new Set(values)].map(value => JSON.stringify(value)).join(' | ');
}

/** The list literal a module-level name is bound to, once. */
function readBoundList(source: string, name: string): string | undefined {
  if (countBindings(source, name) !== 1) {
    return undefined;
  }
  return new RegExp(String.raw`^${name}\s*(?::[^=\n]*)?=\s*(\[[^\]]*\])`, 'm').exec(source)?.[1];
}

/** How many module-level statements bind `name`, so one rebound later is told apart. */
function countBindings(source: string, name: string): number {
  return [
    ...source.matchAll(new RegExp(String.raw`^${name}\s*(?::[^=\n]*)?(?:[-+*/%|&^@]|//|\*\*)?=(?!=)`, 'gm'))
  ].length;
}
