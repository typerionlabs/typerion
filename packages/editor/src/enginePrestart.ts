/*
 * Where and when a reader's native engine starts: the cells that need it, and an idle moment once one
 * nears. It loads only on a fast connection after the page has, so first load carries none of it.
 */

import {listRCellImports} from '@typerionlabs/format/cells';
import type {ReaderImports, RuntimeHost} from '@typerionlabs/runtime';

import {READING_LANGUAGES} from '#/readerLanguages.ts';
import type {ArticleCell} from '#/types/reader.ts';

/*
 * Constants.
 */

/** Root-margin percentages measure width, so use the reader's screen height instead. */
const ENGINE_AHEAD_SCREENS = 3;

/** At most this long to wait for an idle moment before starting the engine anyway. */
const IDLE_TIMEOUT_MS = 3000;

/**
 * A TypeScript or prose cell's import of another cell, by name. It isn't the format's import parser,
 * which would bring a JavaScript parser into every reader's page. A false match costs only an early
 * load.
 */
const CELL_SPECIFIER_PATTERN = /['"`]cell[:.]([a-z0-9_-]+)['"`]/g;
const PYTHON_CELL_PATTERN = /\b(?:from|import)\s+cell\.([a-z0-9_]+)/g;

/*
 * Helpers.
 */

/**
 * The cells that need an engine: its own, those importing a notebook that holds it, and every cell
 * that reads one. Captured imports distinguish native notebooks from constants sets.
 */
export function listEngineCells(
  cells: readonly ArticleCell[],
  imports: ReaderImports | undefined,
  language: Parameters<RuntimeHost['preloadEngine']>[0]
): ReadonlySet<string> {
  const engineNotebooks = listEngineNotebooks(imports, language);
  const needed = new Set<string>();
  // A cell reads only the cells above it, so one pass in order reaches every reader.
  for (const {cell} of cells) {
    if (
      READING_LANGUAGES[cell.language].preloader === language ||
      (imports !== undefined &&
        Object.hasOwn(imports.importsByCell, cell.name) &&
        imports.importsByCell[cell.name].some(specifier => engineNotebooks.has(specifier))) ||
      listReadCells(cell).some(name => needed.has(name))
    ) {
      needed.add(cell.name);
    }
  }
  return needed;
}

/**
 * Asks for an engine once a section of a cell that needs it nears and the browser idles.
 * Nothing in a browser without idle callbacks.
 * @sideEffect Watches the sections. Returns the teardown.
 */
export function watchEngineCells(
  article: HTMLElement,
  {cells, imports}: {readonly cells: readonly ArticleCell[]; readonly imports: ReaderImports | undefined},
  language: Parameters<RuntimeHost['preloadEngine']>[0],
  preload: () => void
): () => void {
  const view = article.ownerDocument.defaultView;
  const names = listEngineCells(cells, imports, language);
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
        article.setAttribute(`data-${language}-prestart`, isNear ? 'scheduled' : 'outside');
        if (isNear) {
          observer.disconnect();
          handles.idle ??= view.requestIdleCallback(
            () => {
              article.setAttribute(`data-${language}-prestart`, 'started');
              preload();
            },
            {timeout: IDLE_TIMEOUT_MS}
          );
        }
      },
      {
        root: article.ownerDocument,
        rootMargin: `${article.ownerDocument.documentElement.clientHeight * ENGINE_AHEAD_SCREENS}px 0px`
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

/** Imported notebooks that run an engine directly or through another captured notebook. */
function listEngineNotebooks(
  imports: ReaderImports | undefined,
  language: Parameters<RuntimeHost['preloadEngine']>[0]
): ReadonlySet<string> {
  const notebooks = imports?.notebooks ?? [];
  const needed = new Set(
    notebooks.flatMap(notebook =>
      notebook.cells.some(cell => cell.language === language) ? [notebook.specifier] : []
    )
  );
  // Each pass adds the importers of what the last found, until a pass adds none. `let` for that
  // progress, which a fixed point reads most plainly as.
  for (let grew = true; grew;) {
    grew = false;
    for (const notebook of notebooks) {
      if (
        !needed.has(notebook.specifier) &&
        Object.keys(notebook.imports).some(specifier => needed.has(specifier))
      ) {
        needed.add(notebook.specifier);
        grew = true;
      }
    }
  }
  return needed;
}

function listReadCells(cell: ArticleCell['cell']): readonly string[] {
  switch (cell.language) {
    case 'r':
      return listRCellImports(cell.source);
    case 'py':
      return [...cell.source.matchAll(PYTHON_CELL_PATTERN)].map(match => match[1].replaceAll('_', '-'));
    case 'md':
    case 'data':
    case 'ts':
    case 'lua':
    case 'sql':
      return [...cell.source.matchAll(CELL_SPECIFIER_PATTERN)].flatMap(match => match[1] ?? []);
  }
}
