/*
 * The fixes a TypeScript cell's problem offers, in the editor's words: an import of the name it lacks,
 * sharing a name another cell keeps to itself, and removing an npm registry prefix.
 */

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computeSpan} from '#/sourcePositions.ts';
import type {ProblemFix, TypeScriptDiagnostic} from '#/types/compile.ts';

/*
 * Constants.
 */

/** An import fix's title, which names the module but not the name it imports. */
const IMPORT_TITLE_PATTERN = /^(?:Add|Update) import from "([^"]+)"$/;

/** The quoted name in a diagnostic's message, such as `secret` in "Cannot find name 'secret'.". */
const QUOTED_NAME_PATTERN = /'([^']+)'/;

const NPM_PREFIX = 'npm:';

const MISSING_IMPORT_CODES: ReadonlySet<number> = new Set([2307, 2882]);

/** TypeScript's messages for an import of a name another cell declares but doesn't share. */
const UNSHARED_NAME_PATTERN =
  /^Module '"cell:([^"]+)"' (?:declares '([^']+)' locally, but it is not exported|has no exported member '([^']+)')/;

/*
 * Helpers.
 */

/**
 * A TypeScript cell's diagnostic's fixes: sharing the name another cell keeps to itself, then the
 * language service's own, each an edit to `cell` alone.
 */
export function computeTypeScriptFixes(
  diagnostic: TypeScriptDiagnostic,
  cell: ProgramCell,
  layout: NotebookProgram
): readonly ProblemFix[] {
  const name = QUOTED_NAME_PATTERN.exec(diagnostic.text)?.[1];
  const serviceFixes = (diagnostic.fixes ?? []).flatMap((fix): readonly ProblemFix[] => {
    const title = computeImportTitle(fix.title, name);
    if (title === undefined) {
      return [];
    }
    const edits = fix.edits.map(edit => ({...computeSpan(cell.source, edit.range), insert: edit.newText}));
    return [{kind: 'edit', title, edits}];
  });
  return [
    ...computeRegistryFixes(diagnostic, cell, name),
    ...computeShareFixes(diagnostic.text, layout),
    ...serviceFixes
  ];
}

function computeRegistryFixes(
  diagnostic: TypeScriptDiagnostic,
  cell: ProgramCell,
  specifier: string | undefined
): readonly ProblemFix[] {
  if (!MISSING_IMPORT_CODES.has(diagnostic.code) || specifier?.startsWith(NPM_PREFIX) !== true) {
    return [];
  }
  const written = cell.source.slice(diagnostic.pos, diagnostic.end);
  if (written !== `'${specifier}'` && written !== `"${specifier}"`) {
    return [];
  }
  const from = diagnostic.pos + 1;
  return [
    {
      kind: 'edit',
      title: "Remove 'npm:'",
      edits: [{from, to: from + NPM_PREFIX.length, insert: ''}]
    }
  ];
}

/** Sharing the name a message says another cell keeps to itself, in that cell's language's words. */
function computeShareFixes(message: string, layout: NotebookProgram): readonly ProblemFix[] {
  const [, owner, local, missing] = UNSHARED_NAME_PATTERN.exec(message) ?? [];
  const name = local ?? missing;
  if (owner === undefined || name === undefined) {
    return [];
  }
  if (layout.cells.some(cell => cell.name === owner)) {
    return [{kind: 'share', title: `Export ${name} from ${owner}`, cell: owner, name}];
  }
  const module = layout.sharedModules.find(candidate => candidate.cell === owner);
  return module === undefined ? [] : computeNativeShareFix(module, owner, name);
}

function computeNativeShareFix(
  module: NotebookProgram['sharedModules'][number],
  owner: string,
  name: string
): readonly ProblemFix[] {
  const shareFix = CHECKING_LANGUAGES[module.language].declarations.shareFix;
  if (shareFix === undefined || module.hasDynamicExports || module.exportedNames.includes(name)) {
    return [];
  }
  return [{kind: 'share', title: shareFix.writeTitle(owner, name), cell: owner, name}];
}

/** An import fix's title, naming what it imports, or none for any other kind of fix. */
function computeImportTitle(title: string, name: string | undefined): string | undefined {
  const specifier = IMPORT_TITLE_PATTERN.exec(title)?.[1];
  if (specifier === undefined || name === undefined) {
    return undefined;
  }
  return `Import ${name} from ${specifier}`;
}
