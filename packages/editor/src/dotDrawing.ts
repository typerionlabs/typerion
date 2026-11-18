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
  return reply.type === 'problem' ? {problem: reply.problem} : {svg: sanitizeDiagramSvg(reply.svg)};
}

/** Why Graphviz can't draw `source`, in the words its drawing would show, or `undefined` when it can. */
export async function checkDot(source: string): Promise<DiagramProblem | undefined> {
  const reply = await draw({source, theme: 'light'});
  return reply.type === 'problem' ? {problem: reply.problem, line: reply.line} : undefined;
}
