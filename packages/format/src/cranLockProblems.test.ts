import {describe, expect, it} from 'vite-plus/test';

import {describeImportedCranLock, findCranLockProblem} from '#/cranLockProblems.ts';
import {readNotebookFile} from '#/readNotebookFile.ts';

/*
 * Tests.
 */

describe('findCranLockProblem', () => {
  it("names the first pin an R cell couldn't install, without a remedy", () => {
    expect(findCranLockProblem(readNotebook('r', '[cran]\nglue = "1.8.0"\n"9cli" = "3.6.0"'))).toBe(
      "The lock's CRAN package `9cli` isn't a package name"
    );
    expect(findCranLockProblem(readNotebook('r', '[cran]\nglue = "latest"'))).toBe(
      "The lock's CRAN version for `glue`, `latest`, isn't a version"
    );
  });

  it('reads a direct pin over the resolved one of the same name, as the run installs it', () => {
    const notebook = readNotebook('r', '[cran]\nglue = "1.8.0"\n[resolved.cran]\nglue = "latest"');

    expect(findCranLockProblem(notebook)).toBe(undefined);
  });

  it('finds nothing in a valid lock, or in one no R cell installs from', () => {
    expect(findCranLockProblem(readNotebook('r', '[cran]\nglue = "1.8.0"'))).toBe(undefined);
    expect(findCranLockProblem(readNotebook('ts', '[cran]\nglue = "latest"'))).toBe(undefined);
  });
});

describe('describeImportedCranLock', () => {
  it("leaves the remedy to the imported notebook's author", () => {
    expect(
      describeImportedCranLock('typerion:milo/stars', "The lock's CRAN package `9cli` isn't a package name")
    ).toBe(
      "`typerion:milo/stars`: The lock's CRAN package `9cli` isn't a package name, so its R cells can't run here. Its author needs to fix its lock. Import it again once they have."
    );
  });
});

/*
 * Helpers.
 */

function readNotebook(language: 'r' | 'ts', lock: string) {
  const cell =
    language === 'r'
      ? "```r {#plot}\n#' @export\nscaled <- 3\n```"
      : '```ts {#plot}\nexport const scaled = 3;\n```';
  const {notebook} = readNotebookFile(
    `---\ntyperion: 1\n---\n\n${cell}\n\n\`\`\`toml {.lock}\n${lock}\n\`\`\`\n`
  );
  if (notebook === undefined) {
    throw new Error('The lock fixture must read.');
  }
  return notebook;
}
