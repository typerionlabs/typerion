import {parser} from '@lezer/javascript';

import type {TypeScriptDiagnostic} from '#/types/compile.ts';

/*
 * Constants.
 */

const declarationParser = parser.configure({dialect: 'ts'});
const SOURCE_ROOT = '/notebook/';
const EMITTED_ROOT = `${SOURCE_ROOT}out/`;
const FACE_ROOT = `${SOURCE_ROOT}import-faces/`;
const IMPORT_TYPE = '__TyperionImportedData';
const PRIMITIVE_TYPES: ReadonlySet<string> = new Set([
  'number',
  'string',
  'boolean',
  'bigint',
  'symbol',
  'null',
  'undefined',
  'void',
  'never',
  'unknown',
  'any'
]);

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
const MISSING_MUTATOR =
  /Property '(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|set|add|delete|clear)'/;
const WRITE_CODES: ReadonlySet<number> = new Set([2540, 2542, 2704, 4104, 4105]);
const ASSIGNMENT_CODES: ReadonlySet<number> = new Set([2322, 2345, 2769]);

/*
 * Helpers.
 */

/** Check-only declarations leave the producer's implementation and executable exports untouched. */
export function computeImportFaces(
  declarations: ReadonlyMap<string, string>,
  sources: ReadonlyMap<string, string>
): ReadonlyMap<string, string> {
  return new Map(
    [...declarations].flatMap(([path, source]) => {
      if (!path.startsWith(EMITTED_ROOT)) {
        return [];
      }
      const relative = path.slice(EMITTED_ROOT.length);
      if (!relative.startsWith('cells/') && !relative.startsWith('deps/')) {
        return [];
      }
      const stem = `${SOURCE_ROOT}${relative.slice(0, -'.d.ts'.length)}`;
      const original = sources.get(`${stem}.ts`) ?? sources.get(`${stem}.tsx`) ?? '';
      const declared = new Set(listLocalNames(source));
      const privateNames = listLocalNames(original).filter(name => !declared.has(name));
      const locals = privateNames.map(name => `declare const ${name}: unknown;`).join('\n');
      return [[`${FACE_ROOT}${relative}`, `${protectVariableTypes(source)}\n${locals}\nexport {};\n`]];
    })
  );
}

/** Keeps the checker's explanation and drops only untyped callback noise inside its rejected call. */
export function describeImportWrites(
  diagnostics: readonly TypeScriptDiagnostic[],
  files: ReadonlyMap<string, string>
): readonly TypeScriptDiagnostic[] {
  const writes = diagnostics.filter(checkIsReadonlyError);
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
        : diagnostic
    );
}

function checkIsReadonlyError(diagnostic: TypeScriptDiagnostic): boolean {
  if (WRITE_CODES.has(diagnostic.code)) {
    return true;
  }
  const text = readDiagnosticText(diagnostic);
  return (
    READONLY_ERROR.test(text) &&
    (ASSIGNMENT_CODES.has(diagnostic.code) ||
      ((diagnostic.code === 2339 || diagnostic.code === 2551) && MISSING_MUTATOR.test(text)))
  );
}

function readDiagnosticText(diagnostic: TypeScriptDiagnostic): string {
  return [diagnostic.text, ...(diagnostic.messageChain ?? []).map(readDiagnosticText)].join('\n');
}

function protectVariableTypes(source: string): string {
  const spans: {readonly from: number; readonly to: number}[] = [];
  declarationParser.parse(source).iterate({
    enter(ref) {
      if (ref.name !== 'VariableDeclaration') {
        return;
      }
      for (const annotation of ref.node.getChildren('TypeAnnotation')) {
        if (!PRIMITIVE_TYPES.has(source.slice(annotation.from + 1, annotation.to).trim())) {
          spans.push({from: annotation.from + 1, to: annotation.to});
        }
      }
      return false;
    }
  });
  if (spans.length === 0) {
    return source;
  }
  const typeName = findTypeName(source);
  const pieces = spans.map(({from, to}, index) => {
    const previousEnd = index === 0 ? 0 : (spans[index - 1]?.to ?? 0);
    return `${source.slice(previousEnd, from)} ${typeName}<${source.slice(from, to).trim()}>`;
  });
  return `${pieces.join('')}${source.slice(spans.at(-1)?.to ?? 0)}\n${READONLY_TYPE.replaceAll(IMPORT_TYPE, typeName)}\n`;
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

function unwrapDeclaration(node: ReturnType<typeof declarationParser.parse>['topNode']) {
  if (node.name === 'ExportDeclaration' || node.name === 'AmbientDeclaration') {
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.name.endsWith('Declaration')) {
        return unwrapDeclaration(child);
      }
    }
  }
  return node;
}
