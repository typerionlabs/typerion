import type {ReaderImports} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent, useRef} from 'react';
import type {RefObject} from 'react';

import {EDITING_LANGUAGES} from '#/editingLanguages.ts';
import {readConnectionSpeed} from '#/lib/connection.ts';
import type {ArticleCell} from '#/types/reader.ts';

/*
 * Constants.
 */

const MAY_REACH_PYTHON = /typerion[:.][a-z0-9_-]+[/.][a-z0-9_-]+/;

/**
 * Prepares Python near a reader only after page load and idle on a fast, non-saving connection.
 * R and connections without a speed report wait for actual reach.
 * @sideEffect Watches article sections and calls `onPreload` once per mounted article.
 */
export function usePythonPrestart(
  articleRef: RefObject<HTMLElement | null>,
  cells: readonly ArticleCell[],
  imports: ReaderImports | undefined,
  onPreload: (() => void) | undefined
): void {
  const hasStarted = useRef(false);
  const preload = useEffectEvent(() => {
    if (hasStarted.current) {
      return;
    }
    hasStarted.current = true;
    onPreload?.();
  });
  const readNotebook = useEffectEvent(() => ({cells, imports}));
  const mayUsePython =
    onPreload !== undefined &&
    cells.some(
      ({cell}) =>
        EDITING_LANGUAGES[cell.language].preloader === 'python' || MAY_REACH_PYTHON.test(cell.source)
    );
  useEffect(() => {
    const article = articleRef.current;
    const view = article?.ownerDocument.defaultView ?? null;
    if (article === null || view === null || !mayUsePython || hasStarted.current) {
      return undefined;
    }
    if (readConnectionSpeed() !== 'fast') {
      article.setAttribute('data-python-prestart', 'held');
      return () => article.removeAttribute('data-python-prestart');
    }
    const watch: {stop: () => void; isStopped: boolean} = {stop: () => undefined, isStopped: false};
    article.setAttribute('data-python-prestart', 'watching');
    const start = (): void => {
      void import('#/python/pythonPrestart.ts').then(
        ({watchPythonCells}) => {
          if (!watch.isStopped) {
            watch.stop = watchPythonCells(article, readNotebook(), preload);
          }
        },
        () => undefined
      );
    };
    if (article.ownerDocument.readyState === 'complete') {
      start();
    } else {
      view.addEventListener('load', start, {once: true});
    }
    return () => {
      watch.isStopped = true;
      article.removeAttribute('data-python-prestart');
      view.removeEventListener('load', start);
      watch.stop();
    };
  }, [articleRef, mayUsePython]);
}
