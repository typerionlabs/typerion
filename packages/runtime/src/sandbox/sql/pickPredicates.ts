import type {AsyncDuckDBConnection} from '@duckdb/duckdb-wasm';
import * as v from 'valibot';

import {quoteSqlText} from '#/sandbox/sql/sqlValues.ts';

const syntaxSchema = v.variant('error', [
  v.looseObject({error: v.literal(false)}),
  v.looseObject({error: v.literal(true), error_message: v.string()})
]);

const boundSchema = v.looseObject({
  class: v.literal('OPERATOR'),
  type: v.literal('ARRAY_EXTRACT'),
  children: v.tuple([
    v.looseObject({
      class: v.literal('FUNCTION'),
      function_name: v.literal('getvariable'),
      children: v.tuple([v.looseObject({value: v.looseObject({value: v.string()})})])
    }),
    v.looseObject({value: v.looseObject({value: v.number()})})
  ])
});

// Limit parser output and expansion before constructing the rewritten tree.
const MAX_REWRITE_SIZE = 16 * 1024 * 1024;
const NUMBER_PREFIX = '__typerion_json_number_';
const JSON_TOKEN = /("(?:\\.|[^"\\])*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

export type PickPredicates = {
  readonly bounds: ReadonlyMap<string, 'start' | 'end'>;
  readonly categories: ReadonlySet<string>;
};

type OpenBounds = PickPredicates['bounds'];
type AstPath = readonly (string | number)[];
type CategoryTemplate = {pattern: unknown; input: unknown; inputPath: AstPath};
type RewriteBudget = {remaining: number; replacementSize: number};

export async function rewritePickPredicates(
  connection: AsyncDuckDBConnection,
  source: string,
  predicates: PickPredicates,
  signal: AbortSignal
): Promise<string> {
  if (predicates.bounds.size === 0 && predicates.categories.size === 0) {
    return source;
  }
  checkSize(source.length);
  const template = `select
    list_transform([__typerion_input], lambda __typerion_value: __typerion_value > __typerion_lower and __typerion_value <= __typerion_upper)[1],
    list_transform([__typerion_input], lambda __typerion_value: __typerion_value >= __typerion_lower and __typerion_value < __typerion_upper)[1],
    __typerion_input in (select unnest(getvariable('__typerion_category'))),
    __typerion_input not in (select unnest(getvariable('__typerion_category'))),
    to_json(__typerion_input)`;
  const syntax = await serializeSql(
    connection,
    source,
    signal,
    predicates.categories.size > 0 ? 'category' : 'open-bound'
  );
  const templateSyntax = await serializeSql(connection, template, signal);
  checkSize(syntax.length + templateSyntax.length);
  const prefix = chooseNumberPrefix([syntax, templateSyntax]);
  const parsed = parseSqlJson(syntax, prefix);
  const templateParsed = parseSqlJson(templateSyntax, prefix);
  checkSize(parsed.size + templateParsed.size);
  const tree = parsed.tree;
  const templateTree = templateParsed.tree;
  const statements = sqlRecord(templateTree)?.statements;
  const statement = Array.isArray(statements) ? sqlRecord(statements[0]) : undefined;
  const select = sqlRecord(statement?.node)?.select_list;
  if (!Array.isArray(select) || select.length !== 5) {
    throw invalidSyntax();
  }
  const categoryTemplates = [makeCategoryTemplate(select[2]), makeCategoryTemplate(select[3])];
  signal.throwIfAborted();
  const budget = {
    remaining: MAX_REWRITE_SIZE - parsed.size - templateParsed.size,
    replacementSize: templateParsed.size
  };
  const rewritten = rewriteSqlTree(tree, select, categoryTemplates, predicates, budget);
  signal.throwIfAborted();
  const json = JSON.stringify(rewritten);
  checkSize(json.length);
  const encoded = json.replace(JSON_TOKEN, (token, quoted: string | undefined) => {
    if (quoted === undefined) {
      return token;
    }
    const atom: unknown = JSON.parse(quoted);
    return typeof atom === 'string' && atom.startsWith(prefix) ? atom.slice(prefix.length) : token;
  });
  checkSize(encoded.length);
  signal.throwIfAborted();
  const sql = await readSqlScalar(
    connection,
    `select json_deserialize_sql(${quoteSqlText(encoded)}) as result`,
    signal
  );
  if (typeof sql !== 'string') {
    throw invalidSyntax();
  }
  return sql;
}

async function serializeSql(
  connection: AsyncDuckDBConnection,
  source: string,
  signal: AbortSignal,
  pickKind: 'category' | 'open-bound' = 'open-bound'
): Promise<string> {
  const syntax = await readSqlScalar(
    connection,
    `select json_serialize_sql(${quoteSqlText(source)}) as result`,
    signal
  );
  if (typeof syntax !== 'string') {
    throw invalidSyntax();
  }
  checkSize(syntax.length);
  const result = v.safeParse(syntaxSchema, JSON.parse(syntax));
  if (!result.success) {
    throw invalidSyntax();
  }
  if (result.output.error) {
    if (result.output.error_message === 'Only SELECT statements can be serialized to json!') {
      throw new Error(
        pickKind === 'category'
          ? 'Category picks currently work only in SELECT statements. Filter in a SELECT before using its results in DML.'
          : 'Open pick bounds are supported only in SELECT statements. Move the open-bound expression into a SELECT.'
      );
    }
    throw new Error(result.output.error_message);
  }
  return syntax;
}

async function readSqlScalar(
  connection: AsyncDuckDBConnection,
  sql: string,
  signal: AbortSignal
): Promise<unknown> {
  signal.throwIfAborted();
  const stream = await connection.send(sql);
  const rows: unknown[] = [];
  for await (const batch of stream) {
    signal.throwIfAborted();
    for (const row of batch) {
      rows.push(row.toJSON().result);
    }
  }
  signal.throwIfAborted();
  return rows[0];
}

function checkSize(size: number): void {
  if (size > MAX_REWRITE_SIZE) {
    throw new Error('SQL pick predicate rewriting exceeds the 16 MiB parser budget. Reduce the query size.');
  }
}

function indexNumberPrefixes(source: string, used: Set<number>): void {
  for (const match of source.matchAll(JSON_TOKEN)) {
    if (match[1] === undefined) {
      continue;
    }
    const id = readNumberPrefixId(JSON.parse(match[1]));
    if (id !== undefined) {
      used.add(id);
    }
  }
}

function readNumberPrefixId(atom: unknown): number | undefined {
  if (typeof atom !== 'string' || !atom.startsWith(NUMBER_PREFIX)) {
    return undefined;
  }
  const id = /^(\d+)_/.exec(atom.slice(NUMBER_PREFIX.length))?.[1];
  if (id === undefined) {
    return undefined;
  }
  const value = Number(id);
  return Number.isSafeInteger(value) && String(value) === id ? value : undefined;
}

function chooseNumberPrefix(sources: readonly string[]): string {
  const used = new Set<number>();
  for (const source of sources) {
    indexNumberPrefixes(source, used);
  }
  // At most used.size candidates can be occupied.
  for (let id = 0; id <= used.size; id += 1) {
    if (!used.has(id)) {
      return `${NUMBER_PREFIX}${id}_`;
    }
  }
  throw invalidSyntax();
}

function parseSqlJson(source: string, prefix: string): {tree: unknown; size: number} {
  const size = {value: source.length};
  const encoded = source.replace(JSON_TOKEN, (match, quoted: string | undefined) => {
    if (quoted !== undefined || JSON.stringify(Number(match)) === match) {
      return match;
    }
    const replacement = JSON.stringify(prefix + match);
    size.value += replacement.length - match.length;
    checkSize(size.value);
    return replacement;
  });
  return {tree: JSON.parse(encoded), size: encoded.length};
}

function sqlRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function findTemplatePath(value: unknown, matches: (item: unknown) => boolean): AstPath | undefined {
  if (matches(value)) {
    return [];
  }
  const entries: readonly (readonly [string | number, unknown])[] = Array.isArray(value)
    ? value.map((item, index) => [index, item] as const)
    : Object.entries(sqlRecord(value) ?? {});
  for (const [key, item] of entries) {
    const path = findTemplatePath(item, matches);
    if (path !== undefined) {
      return [key, ...path];
    }
  }
  return undefined;
}

function atPath(value: unknown, path: AstPath): unknown {
  return path.reduce<unknown>((item, key) => {
    if (Array.isArray(item) && typeof key === 'number') {
      return item[key];
    }
    return typeof key === 'string' ? sqlRecord(item)?.[key] : undefined;
  }, value);
}

function makeCategoryTemplate(value: unknown): CategoryTemplate {
  const inputPath = findTemplatePath(value, item => {
    const record = sqlRecord(item);
    return (
      record?.class === 'COLUMN_REF' &&
      Array.isArray(record.column_names) &&
      record.column_names.length === 1 &&
      record.column_names[0] === '__typerion_input'
    );
  });
  const categoryPath = findTemplatePath(value, item => item === '__typerion_category');
  if (inputPath === undefined || categoryPath === undefined) {
    throw invalidSyntax();
  }
  const commonLength = inputPath.findIndex((key, index) => categoryPath[index] !== key);
  if (commonLength < 0) {
    throw invalidSyntax();
  }
  const pattern = atPath(value, inputPath.slice(0, commonLength));
  const relativeInput = inputPath.slice(commonLength);
  const input = atPath(pattern, relativeInput);
  if (sqlRecord(pattern) === undefined || sqlRecord(input) === undefined) {
    throw invalidSyntax();
  }
  return {pattern, input, inputPath: relativeInput};
}

function matchesCategoryTemplate(
  value: unknown,
  template: unknown,
  input: unknown,
  categories: ReadonlySet<string>
): boolean {
  if (template === input) {
    return sqlRecord(value) !== undefined;
  }
  if (template === '__typerion_category') {
    return typeof value === 'string' && categories.has(value);
  }
  if (Array.isArray(template)) {
    return (
      Array.isArray(value) &&
      value.length === template.length &&
      template.every((item, index) => matchesCategoryTemplate(value[index], item, input, categories))
    );
  }
  const expected = sqlRecord(template);
  if (expected === undefined) {
    return value === template;
  }
  const actual = sqlRecord(value);
  return actual !== undefined && matchesCategoryRecord(actual, expected, input, categories);
}

function matchesCategoryRecord(
  actual: Record<string, unknown>,
  expected: Record<string, unknown>,
  input: unknown,
  categories: ReadonlySet<string>
): boolean {
  const relevant = (key: string): boolean => key !== 'alias' && key !== 'query_location';
  const keys = Object.keys(expected).filter(relevant);
  return (
    keys.length === Object.keys(actual).filter(relevant).length &&
    keys.every(
      key =>
        Object.hasOwn(actual, key) && matchesCategoryTemplate(actual[key], expected[key], input, categories)
    )
  );
}

function replaceAtPath(value: unknown, path: AstPath, replacement: unknown): unknown {
  if (path.length === 0) {
    return replacement;
  }
  const [key, ...rest] = path;
  if (Array.isArray(value) && typeof key === 'number') {
    return value.map((item, index) => (index === key ? replaceAtPath(item, rest, replacement) : item));
  }
  const record = sqlRecord(value);
  if (record === undefined || typeof key !== 'string' || !Object.hasOwn(record, key)) {
    throw invalidSyntax();
  }
  return {...record, [key]: replaceAtPath(record[key], rest, replacement)};
}

function rewriteSqlTree(
  value: unknown,
  templates: readonly unknown[],
  categoryTemplates: readonly CategoryTemplate[],
  predicates: PickPredicates,
  budget: RewriteBudget
): unknown {
  if (Array.isArray(value)) {
    return value.map(item => rewriteSqlTree(item, templates, categoryTemplates, predicates, budget));
  }
  const record = sqlRecord(value);
  if (record === undefined) {
    return value;
  }
  const fields = Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key,
      rewriteSqlTree(item, templates, categoryTemplates, predicates, budget)
    ])
  );
  if (fields.class === 'BETWEEN') {
    return rewriteBetween(fields, templates, predicates.bounds, budget);
  }
  for (const category of categoryTemplates) {
    if (matchesCategoryTemplate(fields, category.pattern, category.input, predicates.categories)) {
      budget.remaining -= budget.replacementSize;
      if (budget.remaining < 0) {
        checkSize(MAX_REWRITE_SIZE + 1);
      }
      const input = atPath(fields, category.inputPath);
      const wrapped = substituteSqlTemplate(templates[4], {__typerion_input: input});
      return replaceAtPath(fields, category.inputPath, wrapped);
    }
  }
  return fields;
}

function rewriteBetween(
  fields: Record<string, unknown>,
  templates: readonly unknown[],
  bounds: OpenBounds,
  budget: RewriteBudget
): unknown {
  const lowerName = readBoundName(fields.lower, 1);
  const upperName = readBoundName(fields.upper, 2);
  if (lowerName === undefined || lowerName !== upperName) {
    return fields;
  }
  const open = bounds.get(lowerName);
  if (open === undefined) {
    return fields;
  }
  budget.remaining -= budget.replacementSize;
  if (budget.remaining < 0) {
    checkSize(MAX_REWRITE_SIZE + 1);
  }
  const substitutions = {
    __typerion_input: fields.input,
    __typerion_lower: fields.lower,
    __typerion_upper: fields.upper
  };
  const replacement = sqlRecord(substituteSqlTemplate(templates[open === 'start' ? 0 : 1], substitutions));
  if (replacement === undefined) {
    throw invalidSyntax();
  }
  return {...replacement, alias: fields.alias};
}

function readBoundName(value: unknown, index: number): string | undefined {
  const parsed = v.safeParse(boundSchema, value);
  if (!parsed.success || parsed.output.children[1].value.value !== index) {
    return undefined;
  }
  return parsed.output.children[0].children[0].value.value;
}

function substituteSqlTemplate(value: unknown, substitutions: Readonly<Record<string, unknown>>): unknown {
  if (Array.isArray(value)) {
    return value.map(item => substituteSqlTemplate(item, substitutions));
  }
  const record = sqlRecord(value);
  if (record === undefined) {
    return value;
  }
  if (
    record.class === 'COLUMN_REF' &&
    Array.isArray(record.column_names) &&
    record.column_names.length === 1
  ) {
    const name = record.column_names[0];
    if (typeof name === 'string' && Object.hasOwn(substitutions, name)) {
      return substitutions[name];
    }
  }
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [key, substituteSqlTemplate(item, substitutions)])
  );
}

function invalidSyntax(): Error {
  return new Error("SQL's parser returned a result the runtime can't read.");
}
