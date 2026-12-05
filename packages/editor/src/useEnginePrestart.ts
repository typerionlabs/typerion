import type {ReaderImports, RuntimeHost} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent, useRef} from 'react';
import type {RefObject} from 'react';

import {readConnectionSpeed} from '#/lib/connection.ts';
import {READING_LANGUAGES, READING_RUNTIME_LANGUAGES} from '#/readerLanguages.ts';
import type {ArticleCell} from '#/types/reader.ts';

/*
 * Constants.
 */

const MAY_REACH_PYTHON = /typerion[:.][a-z0-9_-]+[/.][a-z0-9_-]+/;

/**
 * Prepares a native engine near a reader after page load and idle on a fast, non-saving connection.
 * R and connections without a speed report wait for actual reach.
 * @sideEffect Watches article sections and calls `onPreload` once per mounted article.
 */
export function useEnginePrestart(
  language: Parameters<RuntimeHost['preloadEngine']>[0],
  articleRef: RefObject<HTMLElement | null>,
  cells: readonly ArticleCell[],
  imports: ReaderImports | undefined,
  onPreload: RuntimeHost['preloadEngine'] | undefined,
  runId: number | undefined
): void {
  const hasStarted = useRef(false);
  const preload = useEffectEvent(() => {
    if (hasStarted.current) {
      return;
    }
    hasStarted.current = true;
    onPreload?.(language);
  });
  const readNotebook = useEffectEvent(() => ({cells, imports}));
  const mayUseEngine =
    runId !== undefined && onPreload !== undefined && checkMayUseEngine(cells, imports, language);
  useEffect(() => {
    const article = articleRef.current;
    const view = article?.ownerDocument.defaultView ?? null;
    if (article === null || view === null || !mayUseEngine || hasStarted.current) {
      return undefined;
    }
    const attribute = `data-${language}-prestart`;
    if (readConnectionSpeed() !== 'fast') {
      article.setAttribute(attribute, 'held');
      return () => article.removeAttribute(attribute);
    }
    const watch: {stop: () => void; isStopped: boolean} = {stop: () => undefined, isStopped: false};
    article.setAttribute(attribute, 'watching');
    const start = (): void => {
      void import('#/enginePrestart.ts').then(
        ({watchEngineCells}) => {
          if (!watch.isStopped) {
            watch.stop = watchEngineCells(article, readNotebook(), language, preload);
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
      article.removeAttribute(attribute);
      view.removeEventListener('load', start);
      watch.stop();
    };
  }, [articleRef, mayUseEngine, language]);
}

function checkMayUseEngine(
  cells: readonly ArticleCell[],
  imports: ReaderImports | undefined,
  language: Parameters<RuntimeHost['preloadEngine']>[0]
): boolean {
  if (cells.some(({cell}) => READING_LANGUAGES[cell.language].preloader === language)) {
    return true;
  }
  if (language === 'python') {
    return cells.some(({cell}) => MAY_REACH_PYTHON.test(cell.source));
  }
  return (
    imports?.notebooks.some(notebook =>
      notebook.cells.some(
        cell => READING_RUNTIME_LANGUAGES[cell.language ?? 'typescript'].preloader === language
      )
    ) === true
  );
}
