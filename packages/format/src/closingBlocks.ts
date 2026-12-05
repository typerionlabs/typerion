import {parse as parseToml, stringify as stringifyToml, TomlError} from 'smol-toml';
import * as v from 'valibot';

import {quoteAuthorText} from '#/authorText.ts';
import {NotebookFileError, RESERVED_KEYS} from '#/problems.ts';
import {notebookDataPinsSchema} from '#/schemas/dataPins.ts';
import {luaPackageFilesSchema, SHA256_PATTERN} from '#/schemas/lock.ts';
import {notebookImportPinsSchema} from '#/schemas/notebook.ts';
import type {Lock, LockEcosystem, LockEntry, LockTables} from '#/types/notebook.ts';

/*
 * Constants.
 */

export const REFERENCES_CLASS = 'references';

export const LOCK_CLASS = 'lock';

/** In the order a writer writes them. */
const LOCK_ECOSYSTEMS: readonly LockEcosystem[] = ['npm', 'pypi', 'cran', 'luarocks'];

/** The table of what the pinned packages depend on, with a table per ecosystem under it. */
const RESOLVED_TABLE = 'resolved';

const IMPORTS_TABLE = 'imports';

const DATA_TABLE = 'data';

/** How a sentence names each ecosystem, as its registry spells itself. */
const ECOSYSTEM_LABELS: Readonly<Record<LockEcosystem, string>> = {
  npm: 'npm',
  pypi: 'PyPI',
  cran: 'CRAN',
  luarocks: 'LuaRocks'
};

/** An entry each ecosystem's sentences show as the form that passes. */
const ECOSYSTEM_EXAMPLES: Readonly<Record<LockEcosystem, {readonly name: string; readonly version: string}>> =
  {
    npm: {name: 'axios', version: '1.20.0'},
    pypi: {name: 'plotly', version: '6.0.0'},
    cran: {name: 'glue', version: '1.8.0'},
    luarocks: {name: 'lunajson', version: '1.2.3-1'}
  };

/** What the entry schema found wrong, which `describeEntryIssue` turns into a sentence. */
const ENTRY_ISSUES = {
  table: 'table',
  version: 'version',
  sha256: 'sha256',
  root: 'root',
  closureSha256: 'closure-sha256',
  closureWithoutRoot: 'closure-without-root'
} as const;

const TOML_FORM = 'A table is `[name]`, and an entry is `name = "text"`.';

/*
 * Schemas.
 */

/** Root provenance distinguishes a changed native package request from its resolved closure. */
const lockEntrySchema = v.pipe(
  v.union(
    [
      v.pipe(
        v.string(),
        v.transform(version => ({
          version,
          sha256: undefined,
          root: undefined,
          closure_sha256: undefined,
          lua: undefined
        }))
      ),
      v.pipe(
        v.looseObject({
          version: v.string(),
          sha256: v.optional(v.unknown()),
          root: v.optional(v.unknown()),
          closure_sha256: v.optional(v.unknown()),
          lua: v.optional(luaPackageFilesSchema)
        }),
        v.transform(entry => ({
          version: entry.version,
          sha256: entry.sha256,
          root: entry.root,
          closure_sha256: entry.closure_sha256,
          lua: entry.lua
        }))
      )
    ],
    ENTRY_ISSUES.version
  ),
  // Checked after the union, so an entry whose version is fine says what's wrong with its hash.
  v.check(
    entry =>
      entry.sha256 === undefined || (typeof entry.sha256 === 'string' && SHA256_PATTERN.test(entry.sha256)),
    ENTRY_ISSUES.sha256
  ),
  v.check(entry => entry.root === undefined || entry.root === true, ENTRY_ISSUES.root),
  v.check(
    entry =>
      entry.closure_sha256 === undefined ||
      (typeof entry.closure_sha256 === 'string' && SHA256_PATTERN.test(entry.closure_sha256)),
    ENTRY_ISSUES.closureSha256
  ),
  v.check(
    entry => entry.closure_sha256 === undefined || entry.root === true,
    ENTRY_ISSUES.closureWithoutRoot
  ),
  v.transform((entry): LockEntry => {
    const pin = createLockEntry(entry.version, entry.sha256 as string | undefined, entry.lua);
    if (entry.root !== true) {
      return pin;
    }
    if (entry.closure_sha256 === undefined) {
      return {...pin, isRoot: true};
    }
    return {...pin, isRoot: true, closureSha256: entry.closure_sha256 as string};
  })
);

const lockTablesSchema = v.looseObject(
  Object.fromEntries(
    LOCK_ECOSYSTEMS.map(ecosystem => [
      ecosystem,
      v.optional(v.record(v.string(), lockEntrySchema, ENTRY_ISSUES.table))
    ])
  )
);

/*
 * Helpers.
 */

/** `line` is the fence's opening line. */
export function readLock(source: string, line: number): Lock {
  const parsed = parseLockToml(source, line);
  const resolved = parsed[RESOLVED_TABLE];
  // A `resolved` that holds no tables, such as a string, resolves nothing.
  const isResolvedTable = typeof resolved === 'object' && !Array.isArray(resolved);
  const lock: Lock = {
    packages: readLockTables(parsed, line, ''),
    resolved: isResolvedTable ? readLockTables(resolved, line, `${RESOLVED_TABLE}.`) : {},
    kept: Object.fromEntries(Object.entries(parsed).filter(([key]) => !checkIsReadLockKey(key)))
  };
  const imports = readPins(notebookImportPinsSchema, parsed[IMPORTS_TABLE], line);
  const data = readPins(notebookDataPinsSchema, parsed[DATA_TABLE], line);
  return withPins(withPins(lock, IMPORTS_TABLE, imports), DATA_TABLE, data);
}

export function checkIsReadLockKey(key: string): boolean {
  return (
    key === RESOLVED_TABLE ||
    key === IMPORTS_TABLE ||
    key === DATA_TABLE ||
    (LOCK_ECOSYSTEMS as readonly string[]).includes(key)
  );
}

export function writeLock(lock: Lock): string {
  const keptEntries = Object.entries(lock.kept);
  const keptValues = Object.fromEntries(keptEntries.filter(([, value]) => !checkIsTomlTable(value)));
  const keptTables = Object.fromEntries(keptEntries.filter(([, value]) => checkIsTomlTable(value)));
  // TOML puts a document's top-level values before its first table, so kept values lead.
  const parts = [
    writeKeptToml(keptValues),
    writeImportPins(lock.imports),
    writeDataPins(lock.data),
    ...LOCK_ECOSYSTEMS.map(ecosystem => writeLockTable(ecosystem, lock.packages[ecosystem])),
    ...LOCK_ECOSYSTEMS.map(ecosystem =>
      writeLockTable(`${RESOLVED_TABLE}.${ecosystem}`, lock.resolved[ecosystem])
    ),
    writeKeptToml(keptTables)
  ];
  return parts
    .filter(part => part !== '')
    .join('\n')
    .trimEnd();
}

/** Reads `[imports]` or `[data]`, leaving out an empty table. */
function readPins(
  schema: typeof notebookImportPinsSchema,
  value: unknown,
  line: number
): Readonly<Record<string, string>> | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(schema, value);
  if (!parsed.success) {
    throw new NotebookFileError('invalid-lock-entry', line, parsed.issues[0].message);
  }
  return Object.keys(parsed.output).length === 0 ? undefined : parsed.output;
}

function writeImportPins(imports: Readonly<Record<string, string>> | undefined): string {
  if (imports === undefined || Object.keys(imports).length === 0) {
    return '';
  }
  const lines = Object.entries(imports)
    .toSorted(([left], [right]) => compareLockNames(left, right))
    .map(([name, hash]) => `${writeTomlKey(name)} = ${writeTomlString(hash)}\n`);
  return `[${IMPORTS_TABLE}]\n${lines.join('')}`;
}

function withPins(
  lock: Lock,
  table: typeof IMPORTS_TABLE | typeof DATA_TABLE,
  pins: Readonly<Record<string, string>> | undefined
): Lock {
  if (pins === undefined) {
    return lock;
  }
  return {...lock, [table]: pins};
}

/** Plain code point order, which is also the snapshot manifest's, since a path is ASCII. */
function writeDataPins(data: Readonly<Record<string, string>> | undefined): string {
  if (data === undefined || Object.keys(data).length === 0) {
    return '';
  }
  const lines = Object.entries(data)
    .toSorted(([left], [right]) => compareCodePoints(left, right))
    .map(([path, hash]) => `${writeTomlString(path)} = ${writeTomlString(hash)}\n`);
  return `[${DATA_TABLE}]\n${lines.join('')}`;
}

function parseLockToml(source: string, line: number): Record<string, unknown> {
  try {
    return parseToml(source);
  } catch (error) {
    if (!(error instanceof TomlError)) {
      throw error;
    }
    // A TOML error's line counts from the fence's content, which starts on the line after the fence.
    const fileLine = line + error.line;
    throw new NotebookFileError(
      'lock-not-toml',
      fileLine,
      `The lock isn't valid TOML at line ${fileLine}. ${TOML_FORM}`
    );
  }
}

/** `at` is where the tables sit in the lock, as `resolved.`, for the error's path. */
function readLockTables(tables: unknown, line: number, at: string): LockTables {
  checkReservedNames(tables, line, at);
  const read = v.safeParse(lockTablesSchema, tables);
  if (!read.success) {
    throw new NotebookFileError('invalid-lock-entry', line, describeEntryIssue(read.issues[0], at));
  }
  return Object.fromEntries(
    LOCK_ECOSYSTEMS.flatMap(ecosystem => {
      const entries = read.output[ecosystem];
      if (entries === undefined || Object.keys(entries).length === 0) {
        return [];
      }
      if (ecosystem !== 'luarocks' && Object.values(entries).some(entry => entry.lua !== undefined)) {
        throw new NotebookFileError(
          'invalid-lock-entry',
          line,
          `The lock's \`${at}${ecosystem}\` cannot hold Lua module providers. Keep them in LuaRocks.`
        );
      }
      checkRootLocation(entries, ecosystem, at, line);
      return [[ecosystem, entries]];
    })
  );
}

/**
 * Sorts by code point, not locale, so the order is the same everywhere. Lowercasing first keeps `R6`
 * among the lowercase names.
 */
function compareLockNames(left: string, right: string): number {
  const folded = compareCodePoints(left.toLowerCase(), right.toLowerCase());
  return folded === 0 ? compareCodePoints(left, right) : folded;
}

function compareCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(left, character => character.codePointAt(0) ?? 0);
  const rightPoints = Array.from(right, character => character.codePointAt(0) ?? 0);
  const differing = leftPoints.findIndex((point, index) => point !== rightPoints[index]);
  if (differing === -1) {
    return leftPoints.length - rightPoints.length;
  }
  return leftPoints[differing] - (rightPoints[differing] ?? -1);
}

/** A hashed entry is an inline table, so it stays on one line. */
function writeLockTable(header: string, entries: Readonly<Record<string, LockEntry>> | undefined): string {
  if (entries === undefined || Object.keys(entries).length === 0) {
    return '';
  }
  const lines = Object.entries(entries)
    .toSorted(([left], [right]) => compareLockNames(left, right))
    .map(([name, entry]) => `${writeTomlKey(name)} = ${writeLockEntry(entry)}\n`);
  return `[${header}]\n${lines.join('')}`;
}

function writeLockEntry(entry: LockEntry): string {
  const fields = [`version = ${writeTomlString(entry.version)}`];
  if (entry.sha256 !== undefined) {
    fields.push(`sha256 = ${writeTomlString(entry.sha256)}`);
  }
  if (entry.isRoot === true) {
    fields.push('root = true');
  }
  if (entry.closureSha256 !== undefined) {
    fields.push(`closure_sha256 = ${writeTomlString(entry.closureSha256)}`);
  }
  if (entry.lua !== undefined) {
    fields.push(
      `lua = {modules = ${writeStringTable(entry.lua.modules)}, files = ${writeStringTable(entry.lua.files)}}`
    );
  }
  if (fields.length === 1) {
    return writeTomlString(entry.version);
  }
  return `{${fields.join(', ')}}`;
}

function writeTomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : writeTomlString(key);
}

/** A TOML basic string. JSON's escapes are TOML's, apart from DEL, which TOML needs escaped too. */
function writeTomlString(text: string): string {
  return JSON.stringify(text).replaceAll('\x7f', '\\u007f');
}

function writeKeptToml(kept: Readonly<Record<string, unknown>>): string {
  return Object.keys(kept).length === 0 ? '' : stringifyToml(kept);
}

function checkIsTomlTable(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(item => checkIsTomlTable(item) && !Array.isArray(item));
  }
  return typeof value === 'object' && value !== null && !(value instanceof Date);
}

/** A package named as an object key the schema would drop is refused, rather than lost on write. */
function checkReservedNames(tables: unknown, line: number, at: string): void {
  for (const ecosystem of LOCK_ECOSYSTEMS) {
    const entries: unknown =
      typeof tables === 'object' && tables !== null ? Reflect.get(tables, ecosystem) : undefined;
    const names = typeof entries === 'object' && entries !== null ? Object.getOwnPropertyNames(entries) : [];
    const reserved = names.find(name => RESERVED_KEYS.has(name));
    if (reserved !== undefined) {
      throw new NotebookFileError(
        'invalid-lock-entry',
        line,
        `The lock's \`${at}${ecosystem}\` names a package \`${reserved}\`, which a lock can't hold.`
      );
    }
  }
}

function checkRootLocation(
  entries: Readonly<Record<string, LockEntry>>,
  ecosystem: LockEcosystem,
  at: string,
  line: number
): void {
  if (at === `${RESOLVED_TABLE}.` && (ecosystem === 'pypi' || ecosystem === 'luarocks')) {
    return;
  }
  const root = Object.entries(entries).find(([, entry]) => entry.isRoot === true);
  if (root !== undefined) {
    throw new NotebookFileError(
      'invalid-lock-entry',
      line,
      `The lock's ${describeEntry(at, ecosystem, root[0])} is marked \`root = true\`, which only resolved native package tables hold. Leave \`root\` out.`
    );
  }
}

/** The issue's path is the ecosystem, then the package, so a name with dots stays one name. */
function describeEntryIssue(issue: v.BaseIssue<unknown>, at: string): string {
  const [ecosystem, name] = (issue.path ?? []).map(item => String(item.key)) as [LockEcosystem, string?];
  const example = ECOSYSTEM_EXAMPLES[ecosystem];
  if ((issue.path ?? []).some(item => item.key === 'lua')) {
    return `The lock's ${describeEntry(at, ecosystem, name ?? '')} needs Lua module paths and a SHA-256 for each installed file.`;
  }
  if (issue.message === ENTRY_ISSUES.table || name === undefined) {
    return `The lock's \`${at}${ecosystem}\` is a table of packages and their versions, such as \`${example.name} = "${example.version}"\`.`;
  }
  return describePackageEntryIssue(issue.message, describeEntry(at, ecosystem, name), name, example.version);
}

function describePackageEntryIssue(message: string, entry: string, name: string, version: string): string {
  switch (message) {
    case ENTRY_ISSUES.sha256:
      return `The lock's ${entry} needs its \`sha256\` as 64 lowercase hex digits.`;
    case ENTRY_ISSUES.root:
      return `The lock's ${entry} has a \`root\` other than \`true\`. Write \`root = true\`, or leave \`root\` out.`;
    case ENTRY_ISSUES.closureSha256:
      return `The lock's ${entry} needs its \`closure_sha256\` as 64 lowercase hex digits.`;
    case ENTRY_ISSUES.closureWithoutRoot:
      return `The lock's ${entry} has a \`closure_sha256\` but no \`root = true\`. Add \`root = true\`, or leave the digest out.`;
    default:
      return `The lock's ${entry} needs its version in quotes, such as \`${computeExampleEntry(name, version)}\`.`;
  }
}

/** As "resolved PyPI package `plotly`". */
function describeEntry(at: string, ecosystem: LockEcosystem, name: string): string {
  const resolved = at === '' ? '' : 'resolved ';
  return `${resolved}${ECOSYSTEM_LABELS[ecosystem]} package ${quoteAuthorText(name)}`;
}

/** The author's own name in a passing entry, unless it's too long to show whole. */
function computeExampleEntry(name: string, version: string): string {
  const key = writeTomlKey(name);
  return quoteAuthorText(key) === `\`${key}\`` ? `${key} = "${version}"` : `name = "${version}"`;
}

function createLockEntry(version: string, sha256: string | undefined, lua: LockEntry['lua']): LockEntry {
  if (lua === undefined) {
    return {version, sha256};
  }
  return {version, sha256, lua};
}

function writeStringTable(values: Readonly<Record<string, string>>): string {
  const entries = Object.entries(values)
    .toSorted(([left], [right]) => compareCodePoints(left, right))
    .map(([name, value]) => `${writeTomlString(name)} = ${writeTomlString(value)}`);
  return `{${entries.join(', ')}}`;
}
