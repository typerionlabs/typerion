import type {ColorScheme} from '@typerionlabs/ui/palette';

import {computeDiagramSourceProblem, MAX_DIAGRAM_SOURCE_LENGTH} from '#/diagramLimits.ts';
import {computeDiagramKey} from '#/textTemplate.ts';
import type {DiagramDrawing, DiagramProblem, FilledDiagram} from '#/textTemplate.ts';

/*
 * Constants.
 */

const CACHE_LIMIT = 64;
const drawings = new Map<string, Promise<DiagramDrawing>>();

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
  const pending = drawWithLibrary(diagram, theme).catch(error => ({
    problem: error instanceof Error ? error.message : 'This diagram can’t be drawn.'
  }));
  if (drawings.size >= CACHE_LIMIT) {
    const oldest = drawings.keys().next().value;
    if (oldest !== undefined) {
      drawings.delete(oldest);
    }
  }
  drawings.set(key, pending);
  return pending;
}

/**
 * Why a diagram's library can't read its source, or `undefined` when it can. Mermaid only parses, so
 * the check lays nothing out.
 * @sideEffect Loads the diagram's library.
 */
export async function checkDiagram(
  language: FilledDiagram['language'],
  source: string
): Promise<DiagramProblem | undefined> {
  // The drawing refuses a source this long before its library sees it, so the check does too.
  if (source.length > MAX_DIAGRAM_SOURCE_LENGTH) {
    return {problem: computeDiagramSourceProblem(), line: undefined};
  }
  if (language === 'dot') {
    const {checkDot} = await import('#/dotDrawing.ts');
    return checkDot(source);
  }
  const {checkMermaid} = await import('#/mermaidDrawing.ts');
  return checkMermaid(source);
}

async function drawWithLibrary(diagram: FilledDiagram, theme: ColorScheme): Promise<DiagramDrawing> {
  // Browser-only engines are split out so prepared prose and SSR never load their DOM dependencies.
  if (diagram.language === 'dot') {
    const {drawDot} = await import('#/dotDrawing.ts');
    return drawDot(diagram.source, theme);
  }
  const {drawMermaid} = await import('#/mermaidDrawing.ts');
  return drawMermaid(diagram.source, theme);
}
