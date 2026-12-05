import {parser} from '@lezer/javascript';
import {checkHasTypeScriptDefaultExport, listTypeScriptImports} from '@typerionlabs/format/cells';

import {computePosition} from '#/sourcePositions.ts';
import type {TypeScriptDiagnostic, TypeScriptSession} from '#/types/compile.ts';

/*
 * Types.
 */

type ImportFaceSource = {
  readonly source: string;
  readonly imports: readonly string[];
  face: string | undefined;
};

type SyntaxNode = ReturnType<typeof declarationParser.parse>['topNode'];

type FaceExport = {readonly name: string; readonly isProtected: boolean};

/*
 * Constants.
 */

const declarationParser = parser.configure({dialect: 'ts jsx'});
const SOURCE_ROOT = '/notebook/';
const FACE_ROOT = `${SOURCE_ROOT}import-faces/`;
const IMPORT_TYPE = '__TyperionImportedData';

/** Callable state is opaque. Managed handles instead expose read-only payloads through `get`. */
const READONLY_TYPE = `type ${IMPORT_TYPE}<T> =
  T extends (...args: never[]) => unknown ? T :
  T extends abstract new (...args: never[]) => unknown ? T :
  T extends Date | RegExp | Blob | ArrayBuffer ? T :
  T extends ReadonlyMap<infer K, infer V> ? ReadonlyMap<${IMPORT_TYPE}<K>, ${IMPORT_TYPE}<V>> :
  T extends ReadonlySet<infer V> ? ReadonlySet<${IMPORT_TYPE}<V>> :
  T extends {get(): infer V} ? {readonly [K in keyof T]: K extends 'get' ? () => ${IMPORT_TYPE}<V> : ${IMPORT_TYPE}<T[K]>} :
  T extends object ? {readonly [K in keyof T]: ${IMPORT_TYPE}<T[K]>} : T;`;

const OWNERSHIP_MESSAGE = 'Imported values belong to the cell that made them. Copy the value to change it.';
const READONLY_ERROR = /read.?only|ReadonlyMap|ReadonlySet/;
const READONLY_ASSIGNMENT = /is 'readonly' and cannot be assigned/;
const MISSING_MUTATOR =
  /Property '(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|set|add|delete|clear)'/;
const WRITE_CODES: ReadonlySet<number> = new Set([2540, 2542, 2704, 4104, 4105]);
const ASSIGNMENT_CODES: ReadonlySet<number> = new Set([2322, 2345, 2769]);
const UNKNOWN_TYPE_CODE = 18046;

/*
 * Helpers.
 */

/**
 * Source-derived faces defer export types to the real module, without declaration emit.
 * @sideEffect Caches faces by source text until their file leaves the notebook.
 */
export function createImportFaces() {
  const cache = new Map<string, ImportFaceSource>();
  return (sources: ReadonlyMap<string, string>): ReadonlyMap<string, string> => {
    const imported = syncImportFaceSources(cache, sources);
    const faces = new Map<string, string>();
    for (const stem of imported) {
      const path = [`${stem}.ts`, `${stem}.tsx`].find(candidate => sources.has(candidate));
      const cached = path === undefined ? undefined : cache.get(path);
      if (cached === undefined || path === undefined) {
        continue;
      }
      cached.face ??= computeImportFace(path, cached.source);
      faces.set(`${FACE_ROOT}${stem.slice(SOURCE_ROOT.length)}.d.ts`, cached.face);
    }
    return faces;
  };
}

/** Keeps the checker's explanation and drops only untyped callback noise inside its rejected call. */
export function describeImportWrites(
  diagnostics: readonly TypeScriptDiagnostic[],
  files: ReadonlyMap<string, string>,
  session: TypeScriptSession
): readonly TypeScriptDiagnostic[] {
  const writes = diagnostics.filter(
    diagnostic => checkIsReadonlyError(diagnostic) && checkIsImportedWrite(diagnostic, files, session)
  );
  const rejectedCalls = writes.flatMap(diagnostic => {
    if (diagnostic.fileName === undefined || !MISSING_MUTATOR.test(diagnostic.text)) {
      return [];
    }
    const calls: {readonly path: string; readonly from: number; readonly to: number}[] = [];
    declarationParser.parse(files.get(diagnostic.fileName) ?? '').iterate({
      enter(ref) {
        if (ref.name === 'CallExpression' && ref.from <= diagnostic.pos && ref.to >= diagnostic.end) {
          calls.push({path: diagnostic.fileName!, from: ref.from, to: ref.to});
        }
      }
    });
    const call = calls.at(-1);
    return call === undefined ? [] : [call];
  });
  return diagnostics
    .filter(
      diagnostic =>
        !(
          diagnostic.code === 7006 &&
          rejectedCalls.some(
            call =>
              call.path === diagnostic.fileName && call.from <= diagnostic.pos && call.to >= diagnostic.end
          )
        )
    )
    .map(diagnostic =>
      writes.includes(diagnostic)
        ? {...diagnostic, text: `${readDiagnosticText(diagnostic)} ${OWNERSHIP_MESSAGE}`, messageChain: []}
        : describeUnknownCellImport(diagnostic, files, session)
    );
}

function describeUnknownCellImport(
  diagnostic: TypeScriptDiagnostic,
  files: ReadonlyMap<string, string>,
  session: TypeScriptSession
): TypeScriptDiagnostic {
  const path = diagnostic.fileName;
  const source = path === undefined ? undefined : files.get(path);
  if (diagnostic.code !== UNKNOWN_TYPE_CODE || path === undefined || source === undefined) {
    return diagnostic;
  }
  const targets = session.definition(path, computePosition(source, diagnostic.pos));
  const owner = targets.flatMap(target => {
    if (target.path === path) {
      return [];
    }
    const name = /^\/notebook\/(?:import-faces\/)?cells\/(.+?)\.(?:d\.ts|tsx?)$/.exec(target.path)?.[1];
    return name === undefined ? [] : [name];
  })[0];
  if (owner === undefined) {
    return diagnostic;
  }
  const root = declarationParser.parse(source).topNode;
  const node = root.resolveInner(diagnostic.pos, 1);
  const binding = source.slice(node.from, node.to);
  const imported = root.getChildren('ImportDeclaration').flatMap(declaration => {
    const text = source.slice(declaration.from, declaration.to);
    if (!listLocalNames(text).includes(binding)) {
      return [];
    }
    return (listTypeScriptImports(text) ?? []).flatMap(entry => {
      if (!entry.isTypeOnly && entry.specifier.startsWith('cell:')) {
        return [entry.specifier.slice('cell:'.length)];
      }
      return [];
    });
  })[0];
  return {...diagnostic, unknownCell: imported ?? owner};
}

function checkIsReadonlyError(diagnostic: TypeScriptDiagnostic): boolean {
  if (WRITE_CODES.has(diagnostic.code)) {
    return true;
  }
  const text = readDiagnosticText(diagnostic);
  return (
    READONLY_ERROR.test(text) &&
    ((ASSIGNMENT_CODES.has(diagnostic.code) && READONLY_ASSIGNMENT.test(text)) ||
      ((diagnostic.code === 2339 || diagnostic.code === 2551) && MISSING_MUTATOR.test(text)))
  );
}

function checkIsImportedWrite(
  diagnostic: TypeScriptDiagnostic,
  files: ReadonlyMap<string, string>,
  session: TypeScriptSession
): boolean {
  const path = diagnostic.fileName;
  const source = path === undefined ? undefined : files.get(path);
  if (path === undefined || source === undefined) {
    return false;
  }
  const root = declarationParser.parse(source).topNode;
  const at = root.resolveInner(diagnostic.pos, 1);
  const expression = at.name === 'PropertyName' ? at.parent : at;
  const checkReceiver = (node: SyntaxNode | null): boolean => {
    if (node === null) {
      return false;
    }
    if (node.name === 'VariableName') {
      return session
        .definition(path, computePosition(source, node.from))
        .some(target => target.path.startsWith(FACE_ROOT));
    }
    if (node.name === 'DynamicImport') {
      return checkIsNotebookImport(source.slice(node.from, node.to));
    }
    if (node.name === 'ParenthesizedExpression') {
      return checkReceiver(node.firstChild?.nextSibling ?? null);
    }
    if (node.name === 'AwaitExpression') {
      return checkReceiver(node.lastChild);
    }
    if (node.name === 'MemberExpression') {
      return checkReceiver(node.firstChild);
    }
    return false;
  };
  return checkReceiver(expression);
}

function checkIsNotebookImport(source: string): boolean {
  return (listTypeScriptImports(source) ?? []).some(
    entry => entry.specifier.startsWith('cell:') || entry.specifier.startsWith('typerion:')
  );
}

function readDiagnosticText(diagnostic: TypeScriptDiagnostic): string {
  return [diagnostic.text, ...(diagnostic.messageChain ?? []).map(readDiagnosticText)].join('\n');
}

function computeImportFace(path: string, source: string): string {
  const module = JSON.stringify(path.replace(/\.tsx?$/, ''));
  const root = declarationParser.parse(source).topNode;
  const variables = new Set(listVariableNames(source, root));
  const exports: FaceExport[] = [];
  for (let statement = root.firstChild; statement !== null; statement = statement.nextSibling) {
    if (statement.name === 'ExportDeclaration') {
      exports.push(...listStatementExports(source, statement, variables));
    }
  }
  const protectedNames = new Set(exports.filter(entry => entry.isProtected).map(entry => entry.name));
  const forwarded = [`export * from ${module};`];
  if (checkHasTypeScriptDefaultExport(source) && !protectedNames.has('default')) {
    forwarded.push(`export {default} from ${module};`);
  }
  const typeName = findTypeName(source);
  const protectedExports = [...protectedNames].map((name, index) => {
    const local = `${typeName}Value${index}`;
    // Merged type/value exports must retain both namespaces.
    if (exports.some(entry => entry.name === name && !entry.isProtected)) {
      forwarded.push(`import type {${JSON.stringify(name)} as ${local}} from ${module};`);
    }
    return `declare const ${local}: ${typeName}<typeof import(${module})[${JSON.stringify(name)}]>;\nexport {${local} as ${JSON.stringify(name)}};`;
  });
  const locals = listLocalNames(source)
    .filter(name => !exports.some(entry => entry.name === name))
    .map(name => `declare const ${name}: unknown;`);
  return [...forwarded, ...protectedExports, ...locals, READONLY_TYPE.replaceAll(IMPORT_TYPE, typeName)].join(
    '\n'
  );
}

/** @sideEffect Refreshes changed sources and retires removed files from `cache`. */
function syncImportFaceSources(
  cache: Map<string, ImportFaceSource>,
  sources: ReadonlyMap<string, string>
): ReadonlySet<string> {
  for (const path of cache.keys()) {
    if (!sources.has(path)) {
      cache.delete(path);
    }
  }
  const imported = new Set<string>();
  for (const [path, source] of sources) {
    if (cache.get(path)?.source !== source) {
      cache.set(path, {source, imports: listImportedPaths(source), face: undefined});
    }
    for (const dependency of cache.get(path)!.imports) {
      imported.add(dependency);
    }
  }
  return imported;
}

function listImportedPaths(source: string): readonly string[] {
  return (listTypeScriptImports(source) ?? []).flatMap(({specifier}) => {
    if (specifier.startsWith('cell:')) {
      return [`${SOURCE_ROOT}cells/${specifier.slice('cell:'.length)}`];
    }
    if (specifier.startsWith('typerion:')) {
      return [`${SOURCE_ROOT}deps/${specifier.slice('typerion:'.length)}`];
    }
    return [];
  });
}

function listVariableNames(source: string, root: SyntaxNode): readonly string[] {
  const names: string[] = [];
  for (let statement = root.firstChild; statement !== null; statement = statement.nextSibling) {
    const declaration = unwrapDeclaration(statement);
    if (declaration.name === 'VariableDeclaration') {
      names.push(...listLocalNames(source.slice(declaration.from, declaration.to)));
    }
  }
  return names;
}

function listStatementExports(
  source: string,
  statement: SyntaxNode,
  variables: ReadonlySet<string>
): readonly FaceExport[] {
  const declaration = unwrapDeclaration(statement);
  if (statement.getChild('default') !== null) {
    return [
      {
        name: 'default',
        isProtected: declaration.name !== 'FunctionDeclaration' && declaration.name !== 'ClassDeclaration'
      }
    ];
  }
  if (declaration.name === 'VariableDeclaration') {
    return listLocalNames(source.slice(declaration.from, declaration.to)).map(name => ({
      name,
      isProtected: true
    }));
  }
  const declaredName = declaration.getChild('VariableDefinition') ?? declaration.getChild('TypeDefinition');
  if (declaredName !== null) {
    return [{name: source.slice(declaredName.from, declaredName.to), isProtected: false}];
  }
  const namespace = statement.getChild('VariableName');
  if (statement.getChild('Star') !== null && namespace !== null) {
    return [{name: source.slice(namespace.from, namespace.to), isProtected: true}];
  }
  return listGroupExports(source, statement, variables);
}

function listGroupExports(
  source: string,
  statement: SyntaxNode,
  variables: ReadonlySet<string>
): readonly FaceExport[] {
  const exports: FaceExport[] = [];
  const group = statement.getChild('ExportGroup');
  for (let name = group?.firstChild; name != null; name = name.nextSibling) {
    if (name.name !== 'VariableName') {
      continue;
    }
    const local = source.slice(name.from, name.to);
    const alias = name.nextSibling?.name === 'as' ? name.nextSibling.nextSibling : undefined;
    exports.push({
      name: alias == null ? local : source.slice(alias.from, alias.to),
      isProtected: statement.getChild('type') === null && variables.has(local)
    });
    if (alias != null) {
      name = alias;
    }
  }
  return exports;
}

function findTypeName(source: string): string {
  // Each collision needs another candidate without reserving a name in authored code.
  for (let suffix = 0; ; suffix += 1) {
    const name = `${IMPORT_TYPE}${suffix}`;
    if (!source.includes(name)) {
      return name;
    }
  }
}

/** Private names remain recognizable so importing one still offers the author's share fix. */
function listLocalNames(source: string): readonly string[] {
  const names = new Set<string>();
  const root = declarationParser.parse(source).topNode;
  for (let statement = root.firstChild; statement !== null; statement = statement.nextSibling) {
    const declaration = unwrapDeclaration(statement);
    if (declaration.name === 'VariableDeclaration' || declaration.name === 'ImportDeclaration') {
      declaration.toTree().iterate({
        enter(ref) {
          if (ref.name === 'VariableDefinition') {
            names.add(source.slice(declaration.from + ref.from, declaration.from + ref.to));
          }
          if (
            ref.name === 'TypeAnnotation' ||
            ref.name.includes('Function') ||
            ref.name.includes('Expression')
          ) {
            return false;
          }
        }
      });
      continue;
    }
    const name = declaration.getChild('VariableDefinition') ?? declaration.getChild('TypeDefinition');
    if (name !== null) {
      names.add(source.slice(name.from, name.to));
    }
  }
  return [...names];
}

function unwrapDeclaration(node: SyntaxNode) {
  if (node.name === 'ExportDeclaration' || node.name === 'AmbientDeclaration') {
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.name.endsWith('Declaration')) {
        return unwrapDeclaration(child);
      }
    }
  }
  return node;
}
