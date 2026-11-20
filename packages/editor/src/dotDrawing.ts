import type {ColorScheme} from '@typerionlabs/ui/palette';

import {sanitizeDiagramSvg} from '#/diagramSvg.ts';
import {createDotWorkerClient} from '#/dotWorkerClient.ts';
import type {DiagramDrawing, DiagramProblem} from '#/textTemplate.ts';

/*
 * Constants.
 */

const draw = createDotWorkerClient(
  () => new Worker(new URL('./dotDrawing.worker.ts', import.meta.url), {type: 'module', name: 'typerion-dot'})
);

/*
 * Helpers.
 */

/** Native Graphviz parsing/layout runs only in a terminable worker, never on the trusted UI thread. */
export async function drawDot(source: string, theme: ColorScheme): Promise<DiagramDrawing> {
  const reply = await draw({source, theme});
  return reply.type === 'drawing' ? {svg: sanitizeDiagramSvg(reply.svg)} : {problem: reply.problem};
}

/**
 * Why Graphviz can't draw `source`, in the words its drawing would show, or `undefined` when it can.
 * Throws when Graphviz itself couldn't run, which says nothing about the diagram.
 */
export async function checkDot(source: string): Promise<DiagramProblem | undefined> {
  const reply = await draw({source, theme: 'light'});
  if (reply.type === 'unavailable') {
    throw new Error(reply.problem);
  }
  return reply.type === 'problem' ? {problem: reply.problem, line: reply.line} : undefined;
}
