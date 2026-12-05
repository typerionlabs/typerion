import {quoteAuthorText} from '#/authorText.ts';
import {CRAN_PACKAGE_NAME_PATTERN, CRAN_PACKAGE_VERSION_PATTERN} from '#/cranPackages.ts';
import {FILE_LANGUAGES} from '#/fileLanguages.ts';
import type {Notebook} from '#/types/notebook.ts';

/*
 * Helpers.
 */

/**
 * What's wrong with the first CRAN pin `notebook`'s R cells couldn't install, by the pin rule the check
 * and the run share, or `undefined` when there's none or no R cell to install for. It names no remedy,
 * since the reader may be an importer who can't edit that lock.
 */
export function findCranLockProblem(notebook: Notebook): string | undefined {
  if (!notebook.cells.some(cell => FILE_LANGUAGES[cell.language].lockEcosystem === 'cran')) {
    return undefined;
  }
  const entries = {...notebook.lock.resolved.cran, ...notebook.lock.packages.cran};
  for (const [name, entry] of Object.entries(entries)) {
    const problem = describeCranPinProblem(name, entry.version);
    if (problem !== undefined) {
      return problem;
    }
  }
  return undefined;
}

/**
 * What an importer of `specifier` reads when its lock's `problem` stops its R cells. The importer can't
 * fix that lock, so the remedy is its author's.
 */
export function describeImportedCranLock(specifier: string, problem: string): string {
  return `\`${specifier}\`: ${problem}, so its R cells can't run here. Its author needs to fix its lock. Import it again once they have.`;
}

function describeCranPinProblem(name: string, version: string): string | undefined {
  if (!CRAN_PACKAGE_NAME_PATTERN.test(name)) {
    return `The lock's CRAN package ${quoteAuthorText(name)} isn't a package name`;
  }
  if (!CRAN_PACKAGE_VERSION_PATTERN.test(version)) {
    return `The lock's CRAN version for ${quoteAuthorText(name)}, ${quoteAuthorText(version)}, isn't a version`;
  }
  return undefined;
}
