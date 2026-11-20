/*
 * Constants.
 */

/** Typerion's controls module, which defines the only `choice` and `multiselect` narrowed here. */
const CONTROLS_MODULE = 'typerion.input';

/** What each control's value widens to, which the checker reads it as and its options narrow. */
const WIDENED_TYPES: Readonly<Record<string, string>> = {choice: 'string', multiselect: 'string[]'};

/** `day = choice(` or `day = ui.choice(`: a module-level name, with no hint, given a call's value. */
const CALL_PATTERN = /^([A-Za-z_]\w*)\s*=\s*((?:[A-Za-z_]\w*\.)*)([A-Za-z_]\w*)\s*\(/gm;

/** A choice's options, as a list literal or the name of one. */
const OPTIONS_PATTERN = /\boptions\s*=\s*(\[[^\]]*\]|[A-Za-z_]\w*)/;

/** A quoted string with no escapes or prefix, the only option a literal type can name. */
const STRING_LITERAL_PATTERN = /'([^'\\\n]*)'|"([^"\\\n]*)"/g;

/** A triple quote, whose string the plain pattern would misread as two. */
const TRIPLE_QUOTE_PATTERN = /'''|"""/;

/** Only commas and spaces may stand between two options, so adjacent strings that join are refused. */
const OPTION_GAP_PATTERN = /^\s*,\s*$/;

/*
 * Helpers.
 */

/**
 * The checker's types for a Python cell's shares, with each Typerion `choice` or `multiselect` given the
 * union of its options, as `"Transit" | "Radial Velocity"`, so a TypeScript reader can check it
 * exhaustively. Anything that could make the value another string leaves the checker's type: options
 * not spelled out as plain strings, a name bound anywhere else, or a call not from `typerion.input`.
 */
export function narrowPythonChoiceTypes(
  source: string,
  types: ReadonlyMap<string, string>
): ReadonlyMap<string, string> {
  const narrowed = [...source.matchAll(CALL_PATTERN)].flatMap(match => {
    const [whole, name, qualifier, callee] = match;
    if (name === undefined || callee === undefined) {
      return [];
    }
    const control = readControl(source, (qualifier ?? '').slice(0, -1), callee);
    if (control === undefined || types.get(name) !== WIDENED_TYPES[control]) {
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

/**
 * Which of Typerion's controls a call names, by how the cell imports it: `choice` from
 * `from typerion.input import choice`, or `ui.choice` from `import typerion.input as ui`.
 */
function readControl(source: string, qualifier: string, callee: string): string | undefined {
  // The import binds the name once. Any other binding may be some other function.
  const local = qualifier === '' ? callee : qualifier;
  if (qualifier !== CONTROLS_MODULE && countBindings(source, local) !== 1) {
    return undefined;
  }
  if (qualifier === '') {
    return Object.keys(WIDENED_TYPES).find(control => checkImportsName(source, control, callee));
  }
  if (WIDENED_TYPES[callee] === undefined) {
    return undefined;
  }
  return checkImportsModule(source, qualifier) ? callee : undefined;
}

/** Whether the cell's one binding of `local` is `from typerion.input import control`, aliased or not. */
function checkImportsName(source: string, control: string, local: string): boolean {
  const alias = control === local ? '' : String.raw`\s+as\s+${local}`;
  const imported = new RegExp(
    String.raw`^from\s+typerion\.input\s+import\s+\(?[^)\n]*\b${control}${alias}\b(?!\s+as\b)`,
    'm'
  );
  return imported.test(source);
}

/** Whether `qualifier` names `typerion.input`, imported whole or under an alias. */
function checkImportsModule(source: string, qualifier: string): boolean {
  if (qualifier === CONTROLS_MODULE) {
    return /^import\s+typerion\.input\s*$/m.test(source);
  }
  return new RegExp(
    String.raw`^(?:import\s+typerion\.input|from\s+typerion\s+import\s+input)\s+as\s+${qualifier}\s*$`,
    'm'
  ).test(source);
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
  if (list === undefined || TRIPLE_QUOTE_PATTERN.test(list)) {
    return undefined;
  }
  const inner = list.slice(1, -1);
  const literals = [...inner.matchAll(STRING_LITERAL_PATTERN)];
  const gaps = literals.slice(1).map((literal, index) => {
    const before = literals[index];
    const end = before === undefined ? 0 : before.index + before[0].length;
    return inner.slice(end, literal.index);
  });
  // Anything but quoted strings between the brackets, such as a number or a call, has no literal type.
  const isAllStrings = inner.replace(STRING_LITERAL_PATTERN, '').replace(/[\s,]/g, '') === '';
  if (literals.length === 0 || !isAllStrings || !gaps.every(gap => OPTION_GAP_PATTERN.test(gap))) {
    return undefined;
  }
  const values = literals.map(([, single, double]) => single ?? double ?? '');
  return [...new Set(values)].map(value => JSON.stringify(value)).join(' | ');
}

/** The list literal a module-level name is bound to, once. */
function readBoundList(source: string, name: string): string | undefined {
  if (countBindings(source, name) !== 1) {
    return undefined;
  }
  return new RegExp(String.raw`^${name}\s*(?::[^=\n]*)?=\s*(\[[^\]]*\])`, 'm').exec(source)?.[1];
}

/**
 * How many places could bind or change `name`, at any indent: an assignment of any kind, a change in
 * place, a loop, an `as`, an import, a definition, `global` or `del`. It counts too many rather than too
 * few, so a doubtful name keeps the checker's type.
 */
function countBindings(source: string, name: string): number {
  const word = String.raw`(?<![\w.])${name}\b`;
  const patterns = [
    // An assignment's targets: names, dots, commas, stars and brackets before its first `=`.
    new RegExp(
      String.raw`^[ \t]*[\w.,*()[\] \t]*${word}[\w.,*()[\] \t]*?(?:[-+*/%|&^@]|//|\*\*|<<|>>)?=(?!=)`,
      'gm'
    ),
    // A list changed in place no longer holds only the options it was written with.
    new RegExp(
      String.raw`${word}\s*(?:\[[^\]\n]*\]\s*=(?!=)|\.(?:append|extend|insert|remove|pop|clear|sort|reverse)\b)`,
      'g'
    ),
    new RegExp(String.raw`${word}\s*:=`, 'g'),
    new RegExp(String.raw`\bfor\b[^\n]*${word}[^\n]*\bin\b`, 'g'),
    new RegExp(String.raw`\b(?:with|except)\b[^\n]*\bas\s+${name}\b`, 'g'),
    new RegExp(String.raw`\bimport\b[^\n]*${word}`, 'g'),
    new RegExp(String.raw`\b(?:def|class|global|nonlocal|del)\b[^\n]*${word}`, 'g')
  ];
  return patterns.reduce((count, pattern) => count + [...source.matchAll(pattern)].length, 0);
}
