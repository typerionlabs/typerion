/*
 * Types.
 */

/** A tool whose notebooks an author may open where a Typerion notebook goes. */
export type OtherNotebookKind = 'jupyter' | 'marimo';

/*
 * Constants.
 */

const JUPYTER_EXTENSION = /\.ipynb$/i;

/** A marimo file, as Python: `import marimo`, then the app its cells hang from. */
const MARIMO_IMPORT = /^import marimo\b/m;
const MARIMO_APP = /^app = marimo\.App\(/m;

/** A marimo file, as Markdown: its version in the front matter. */
const MARIMO_FRONT_MATTER = /^---\n(?:.*\n)*?marimo-version:/;

/*
 * Helpers.
 */

/** Which tool's notebook a file is, or `undefined` for anything else, which reads as a Typerion file. */
export function recognizeOtherNotebook(fileName: string, text: string): OtherNotebookKind | undefined {
  if (JUPYTER_EXTENSION.test(fileName) || checkIsJupyterJson(text)) {
    return 'jupyter';
  }
  if ((MARIMO_IMPORT.test(text) && MARIMO_APP.test(text)) || MARIMO_FRONT_MATTER.test(text)) {
    return 'marimo';
  }
  return undefined;
}

/** A notebook's JSON, as Jupyter writes it, whatever the file is named. */
function checkIsJupyterJson(text: string): boolean {
  if (!text.trimStart().startsWith('{')) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && 'nbformat' in parsed && 'cells' in parsed;
  } catch {
    return false;
  }
}
