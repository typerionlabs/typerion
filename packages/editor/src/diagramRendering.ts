import type {ColorScheme} from '@typerionlabs/ui/palette';

import {computeDiagramSourceProblem, MAX_DIAGRAM_SOURCE_LENGTH} from '#/diagramLimits.ts';
import {computeDiagramKey} from '#/textTemplate.ts';
import type {DiagramDrawing, DiagramProblem, FilledDiagram} from '#/textTemplate.ts';

/*
 * Constants.
 */

const CACHE_LIMIT = 64;
const drawings = new Map<string, Promise<DiagramDrawing>>();
const verdicts = new Map<string, Promise<DiagramProblem | undefined>>();

/*
 * Helpers.
 */

/** Loads only the required drawing engine and keeps a bounded, single-flight drawing cache. */
export function drawDiagram(diagram: FilledDiagram, theme: ColorScheme): Promise<DiagramDrawing> {
  if (diagram.problem !== undefined) {
    return Promise.resolve({problem: diagram.problem});
  }
  if (diagram.source.length > MAX_DIAGRAM_SOURCE_LENGTH) {
    return Promise.resolve({problem: computeDiagramSourceProblem()});
  }
  if (typeof document === 'undefined') {
    return Promise.resolve({problem: 'Diagrams draw when this notebook opens in a browser.'});
  }
  const key = `${theme}\n${computeDiagramKey(diagram)}`;
  const known = drawings.get(key);
  if (known !== undefined) {
    return known;
  }
  const pending: Promise<DiagramDrawing> = drawWithLibrary(diagram, theme).catch(error => ({
    problem: error instanceof Error ? error.message : 'This diagram can’t be drawn.'
  }));
  remember(drawings, key, pending);
  void pending.then(drawing => {
    if ('problem' in drawing && drawing.pending !== undefined) {
      void drawing.pending.then(completed => {
        if (drawings.get(key) === pending) {
          drawings.set(key, Promise.resolve(completed));
        }
      });
    }
  });
  return pending;
}

/**
 * Why a diagram's library can't draw its source, or `undefined` when it can. Each source is checked
 * once: an edit to a cell's prose asks again of its diagrams, which answer from the last verdict. A
 * check that couldn't run keeps no verdict, so the next ask tries again.
 * @sideEffect Loads the diagram's library.
 */
export function checkDiagram(
  language: FilledDiagram['language'],
  source: string
): Promise<DiagramProblem | undefined> {
  const key = `${language}\n${source}`;
  const known = verdicts.get(key);
  if (known !== undefined) {
    return known;
  }
  const pending = checkWithLibrary(language, source);
  remember(verdicts, key, pending);
  pending.catch(() => verdicts.delete(key));
  return pending;
}

async function checkWithLibrary(
  language: FilledDiagram['language'],
  source: string
): Promise<DiagramProblem | undefined> {
  switch (language) {
    case 'dot': {
      const {checkDot} = await import('#/dotDrawing.ts');
      return checkDot(source);
    }
    case 'mermaid': {
      const {checkMermaid} = await import('#/mermaidDrawing.ts');
      return checkMermaid(source);
    }
    default:
      throw new Error(`Unknown diagram syntax: ${String(language satisfies never)}`);
  }
}

/** @sideEffect Adds `value` to `cache`, dropping its oldest entry past the limit. */
function remember<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(key, value);
}

/** @sideEffect Loads the browser renderer and draws the diagram. */
async function drawWithLibrary(diagram: FilledDiagram, theme: ColorScheme): Promise<DiagramDrawing> {
  // Browser-only engines are split out so prepared prose and SSR never load their DOM dependencies.
  const language = diagram.language;
  switch (language) {
    case 'dot': {
      const {drawDot} = await import('#/dotDrawing.ts');
      return drawDot(diagram.source, theme);
    }
    case 'mermaid': {
      const {drawMermaid} = await import('#/mermaidDrawing.ts');
      return drawMermaid(diagram.source, theme);
    }
    default:
      throw new Error(`Unknown diagram language: ${String(language satisfies never)}`);
  }
}
