/*
 * Where and when a reader's Python starts: the cells that need it, and an idle moment once one nears.
 * It loads only on a fast connection, after the page has, so a reader's first load carries none of it.
 */

import {listRCellImports} from '@typerionlabs/format/cells';
import type {ReaderImports} from '@typerionlabs/runtime';

import type {ArticleCell} from '#/types/reader.ts';

/*
 * Constants.
 */

/** Root-margin percentages measure width, so use the reader's screen height instead. */
const PYTHON_AHEAD_SCREENS = 3;

/** At most this long to wait for an idle moment before starting Python anyway. */
const IDLE_TIMEOUT_MS = 3000;

/**
 * A TypeScript or prose cell's import of another cell, by name. It isn't the format's import parser,
 * which would bring a JavaScript parser into every reader's page. A false match costs only an early
 * load.
 */
const CELL_SPECIFIER_PATTERN = /['"`]cell:([a-z0-9-]+)['"`]/g;

/*
 * Helpers.
 */

/**
 * The cells that need Python: Python's own, those importing a notebook that holds Python, and every
 * cell that reads one. Without the captured imports, an imported notebook counts as holding none, so a
 * notebook of constants sets never starts Python.
 */
export function listPythonCells(
  cells: readonly ArticleCell[],
  imports: ReaderImports | undefined
): ReadonlySet<string> {
  const pythonNotebooks = listPythonNotebooks(imports);
  const python = new Set<string>();
  // A cell reads only the cells above it, so one pass in order reaches every reader.
  for (const {cell} of cells) {
    if (
      cell.language === 'py' ||
      (imports !== undefined &&
        Object.hasOwn(imports.importsByCell, cell.name) &&
        imports.importsByCell[cell.name].some(specifier => pythonNotebooks.has(specifier))) ||
      listReadCells(cell).some(name => python.has(name))
    ) {
      python.add(cell.name);
    }
  }
  return python;
}

/**
 * Asks for Python once a section of a cell that needs it nears and the browser idles. Nothing in a
 * browser without idle callbacks.
 * @sideEffect Watches the sections. Returns the teardown.
 */
export function watchPythonCells(
  article: HTMLElement,
  {cells, imports}: {readonly cells: readonly ArticleCell[]; readonly imports: ReaderImports | undefined},
  preload: () => void
): () => void {
  const view = article.ownerDocument.defaultView;
  const names = listPythonCells(cells, imports);
  if (view === null || names.size === 0 || !('requestIdleCallback' in view)) {
    return () => undefined;
  }
  const handles: {idle: number | undefined; observer: IntersectionObserver | undefined} = {
    idle: undefined,
    observer: undefined
  };
  const watch = (): void => {
    handles.observer?.disconnect();
    if (handles.idle !== undefined) {
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        const isNear = entries.some(entry => entry.isIntersecting);
        article.setAttribute('data-python-prestart', isNear ? 'scheduled' : 'outside');
        if (isNear) {
          observer.disconnect();
          handles.idle ??= view.requestIdleCallback(
            () => {
              article.setAttribute('data-python-prestart', 'started');
              preload();
            },
            {timeout: IDLE_TIMEOUT_MS}
          );
        }
      },
      {
        root: article.ownerDocument,
        rootMargin: `${article.ownerDocument.documentElement.clientHeight * PYTHON_AHEAD_SCREENS}px 0px`
      }
    );
    handles.observer = observer;
    for (const section of article.querySelectorAll<HTMLElement>('[data-reader-section]')) {
      if (names.has(section.getAttribute('data-cell') ?? '')) {
        observer.observe(section);
      }
    }
  };
  watch();
  view.addEventListener('resize', watch);
  return () => {
    view.removeEventListener('resize', watch);
    handles.observer?.disconnect();
    if (handles.idle !== undefined) {
      view.cancelIdleCallback(handles.idle);
    }
  };
}

/** The imported notebooks that run Python: their own Python cells, or a notebook they import that does. */
function listPythonNotebooks(imports: ReaderImports | undefined): ReadonlySet<string> {
  const notebooks = imports?.notebooks ?? [];
  const python = new Set(
    notebooks.flatMap(notebook =>
      notebook.cells.some(cell => cell.language === 'python') ? [notebook.specifier] : []
    )
  );
  // Each pass adds the importers of what the last found, until a pass adds none. `let` for that
  // progress, which a fixed point reads most plainly as.
  for (let grew = true; grew;) {
    grew = false;
    for (const notebook of notebooks) {
      if (
        !python.has(notebook.specifier) &&
        Object.keys(notebook.imports).some(specifier => python.has(specifier))
      ) {
        python.add(notebook.specifier);
        grew = true;
      }
    }
  }
  return python;
}

function listReadCells(cell: ArticleCell['cell']): readonly string[] {
  if (cell.language === 'r') {
    return listRCellImports(cell.source);
  }
  return [...cell.source.matchAll(CELL_SPECIFIER_PATTERN)].flatMap(match => match[1] ?? []);
}
