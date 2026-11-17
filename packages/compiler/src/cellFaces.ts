/*
 * A TypeScript cell shows one face, so a second call to `chart`, `svg`, `table`, `canvas` or `mount`
 * is an error at that call. Read from the source, so the mistake shows before the cell runs. The
 * runtime throws the same error for a face shown from a loop or a function the source can't count.
 */

import type {Cell} from '@typerionlabs/format';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

type FaceHelper = {readonly module: string; readonly name: string; readonly kind: string};

type FaceCall = {readonly kind: string; readonly from: number; readonly to: number};

/*
 * Constants.
 */

const SECOND_FACE_CODE = 'second-face';

/** Every helper that claims a cell's face, with the word its error uses for it, as the runtime's does. */
const FACE_HELPERS: readonly FaceHelper[] = [
  {module: 'typerion:view', name: 'chart', kind: 'chart'},
  {module: 'typerion:view', name: 'svg', kind: 'SVG'},
  {module: 'typerion:view', name: 'table', kind: 'table'},
  {module: 'typerion:view', name: 'canvas', kind: 'canvas'},
  {module: 'typerion:react', name: 'mount', kind: 'React view'}
];

/** The article each face's name takes. */
const ARTICLE_BY_KIND: Readonly<Record<string, string>> = {SVG: 'an'};

/** `mount` renders again into the one tree it made, so calling it twice shows no second face. */
const REPEATABLE_KIND = 'React view';

/** A value import from a built-in module: its clause, `{a, b as c}` or `* as views`, and module. */
const IMPORT_PATTERN =
  /^\s*import\s+(?!type\b)(\{[^}]*\}|\*\s+as\s+[\w$]+)\s*from\s*['"](typerion:[a-z]+)['"]/gm;

/** A string, a template, or a comment, whose text the check skips. */
const SKIPPED_TEXT_PATTERN =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;

/*
 * Helpers.
 */

/** Every face each TypeScript cell shows after its first, as an error naming what came first. */
export function computeSecondFaceProblems(cells: readonly Cell[]): readonly SourceProblem[] {
  return cells
    .filter(cell => cell.language === 'ts')
    .flatMap(cell => {
      const [first, ...rest] = listFaceCalls(cell.source);
      if (first === undefined) {
        return [];
      }
      return rest
        .filter(call => !(call.kind === first.kind && first.kind === REPEATABLE_KIND))
        .map((call): SourceProblem => {
          const what = call.kind === first.kind ? `the second ${call.kind}` : `the ${call.kind}`;
          const shown = `${ARTICLE_BY_KIND[first.kind] ?? 'a'} ${first.kind}`;
          return {
            cell: cell.name,
            span: {from: call.from, to: call.to},
            severity: 'error',
            code: SECOND_FACE_CODE,
            message: `This cell already shows ${shown}. Put ${what} in its own cell.`
          };
        });
    });
}

/** Each call to a face helper the cell imports, by its local name or through a namespace, in order. */
function listFaceCalls(source: string): readonly FaceCall[] {
  const code = source.replace(SKIPPED_TEXT_PATTERN, text => text.replace(/[^\n]/g, ' '));
  const callees = [...source.matchAll(IMPORT_PATTERN)].flatMap(([, clause = '', module]) =>
    FACE_HELPERS.filter(helper => helper.module === module).flatMap(helper => {
      if (clause.startsWith('*')) {
        const namespace = clause.replace(/^\*\s+as\s+/, '');
        return [{callee: `${namespace}.${helper.name}`, kind: helper.kind}];
      }
      return readLocalNames(clause, helper.name).map(callee => ({callee, kind: helper.kind}));
    })
  );
  return callees
    .flatMap(({callee, kind}) =>
      [...code.matchAll(new RegExp(`(?<![\\w$.])${escapeRegExp(callee)}\\s*\\(`, 'g'))].map(match => ({
        kind,
        from: match.index,
        to: match.index + callee.length
      }))
    )
    .toSorted((left, right) => left.from - right.from);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The local names a brace clause gives `name`: itself, or what it is renamed to with `as`. */
function readLocalNames(clause: string, name: string): readonly string[] {
  return clause
    .slice(1, -1)
    .split(',')
    .map(entry => entry.trim().split(/\s+as\s+/))
    .flatMap(([imported, local]) => (imported === name ? [local ?? imported] : []));
}
