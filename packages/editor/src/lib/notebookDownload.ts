/*
 * Constants.
 */

const FILE_SUFFIX = '.typerion.md';

/** Titles without ASCII letters or digits still need a file name. */
const FALLBACK_NAME = 'notebook';

/*
 * Helpers.
 */

/**
 * Downloads serialized notebook text under its title.
 * @sideEffect Creates a temporary Blob URL and clicks a browser download link.
 */
export function downloadNotebookText(text: string, notebookTitle: string): void {
  const url = URL.createObjectURL(new Blob([text], {type: 'text/markdown'}));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = computeNotebookFileName(notebookTitle);
    link.click();
  } finally {
    // Deferring revocation lets the browser consume a successful click.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** A notebook title as a portable `.typerion.md` file name. */
export function computeNotebookFileName(notebookTitle: string): string {
  const name = notebookTitle
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  return `${name === '' ? FALLBACK_NAME : name}${FILE_SUFFIX}`;
}
