import {PALETTE} from '@typerionlabs/ui/palette';
import type {ColorScheme} from '@typerionlabs/ui/palette';
import mermaid from 'mermaid';

import {
  computeDiagramSourceProblem,
  DIAGRAM_DEADLINE_MS,
  MAX_DIAGRAM_SOURCE_LENGTH
} from '#/diagramLimits.ts';
import {sanitizeDiagramSvg} from '#/diagramSvg.ts';
import type {DiagramDrawing, DiagramProblem} from '#/textTemplate.ts';

/*
 * Types.
 */

/** A drawing, the diagram's own problem, or why Mermaid itself couldn't draw, which says nothing of it. */
type MermaidOutcome =
  | {readonly svg: string}
  | DiagramProblem
  | {readonly unavailable: string; readonly pending?: Promise<MermaidOutcome>};

/*
 * Constants.
 */

/** How engines word a module that failed to load, such as a diagram type's chunk a deploy removed. */
const LOAD_FAILURE_PATTERNS = [
  /^Failed to fetch dynamically imported module/,
  /^error loading dynamically imported module/,
  /^Importing a module script failed/
];

const DEADLINE_PROBLEM = 'This diagram is taking longer than expected. Reload the page to try again.';

const LOAD_PROBLEM = 'Mermaid couldn’t load what this diagram needs. Reload the page to try again.';

const MAX_EDGES = 500;
const FONT_FAMILY = 'Typerion Sans, system-ui, sans-serif';
const FONT_SIZE = 14;
// Mermaid owns global configuration and a temporary DOM, so drawings must take turns.
const scheduler = {queue: Promise.resolve<unknown>(undefined), sequence: 0};

/*
 * Helpers.
 */

/**
 * Draws real Mermaid SVG with authored configuration unable to relax its security boundary.
 * @sideEffect Uses a temporary DOM for layout.
 */
export async function drawMermaid(source: string, theme: ColorScheme): Promise<DiagramDrawing> {
  return readMermaidDrawing(await renderMermaid(source, theme));
}

/**
 * Why Mermaid can't draw `source`, in the words its drawing would show, or `undefined` when it can. It
 * draws the diagram as the page does, since a source Mermaid reads can still fail to lay out. Throws when
 * Mermaid itself couldn't draw, such as a chunk that didn't load or a drawing past its deadline.
 * @sideEffect Takes a turn in Mermaid's queue and uses a temporary DOM for layout.
 */
export async function checkMermaid(source: string): Promise<DiagramProblem | undefined> {
  const drawn = await renderMermaid(source, 'light');
  if ('unavailable' in drawn) {
    throw new Error(drawn.unavailable);
  }
  return 'svg' in drawn ? undefined : drawn;
}

/** @sideEffect Takes a turn in Mermaid's queue and uses a temporary DOM for layout. */
function renderMermaid(source: string, theme: ColorScheme): Promise<MermaidOutcome> {
  if (source.length > MAX_DIAGRAM_SOURCE_LENGTH) {
    return Promise.resolve({problem: computeDiagramSourceProblem(), line: undefined});
  }
  const pending: Promise<MermaidOutcome> = scheduler.queue.then(async () => {
    const colors = PALETTE[theme];
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      secure: [
        'secure',
        'securityLevel',
        'startOnLoad',
        'maxTextSize',
        'maxEdges',
        'suppressErrorRendering',
        'htmlLabels',
        'themeCSS',
        'fontFamily',
        'altFontFamily',
        'fontSize',
        'themeVariables',
        'dompurifyConfig'
      ],
      suppressErrorRendering: true,
      maxEdges: MAX_EDGES,
      maxTextSize: MAX_DIAGRAM_SOURCE_LENGTH,
      htmlLabels: false,
      theme: 'base',
      look: 'classic',
      layout: 'dagre',
      fontFamily: FONT_FAMILY,
      fontSize: FONT_SIZE,
      flowchart: {htmlLabels: false, padding: 12, nodeSpacing: 36, rankSpacing: 40, diagramPadding: 4},
      themeVariables: {
        darkMode: theme === 'dark',
        fontFamily: FONT_FAMILY,
        fontSize: `${FONT_SIZE}px`,
        primaryColor: colors.codeBg,
        primaryTextColor: colors.text,
        primaryBorderColor: colors.textMuted,
        lineColor: colors.textMuted,
        secondaryColor: colors.surface,
        tertiaryColor: colors.page,
        background: colors.page
      }
    });
    scheduler.sequence += 1;
    const id = `typerion-diagram-${scheduler.sequence}`;
    try {
      await document.fonts?.load(`${FONT_SIZE}px "Typerion Sans"`).catch(() => undefined);
      const drawing = mermaid
        .render(id, source)
        .then(drawn => ({svg: sanitizeDiagramSvg(drawn.svg)}))
        .catch(error => {
          if (checkIsLoadFailure(error)) {
            return {unavailable: LOAD_PROBLEM};
          }
          return describeMermaidError(error, source);
        })
        .finally(() => {
          document.getElementById(id)?.remove();
          document.getElementById(`d${id}`)?.remove();
        });
      const drawn = await raceDeadline(drawing);
      return drawn ?? {unavailable: DEADLINE_PROBLEM, pending: drawing};
    } catch (error) {
      return describeMermaidError(error, source);
    }
  });
  scheduler.queue = pending
    .then(outcome => {
      if ('unavailable' in outcome) {
        return outcome.pending;
      }
      return undefined;
    })
    .catch(() => undefined);
  return pending;
}

function readMermaidDrawing(outcome: MermaidOutcome): DiagramDrawing {
  if ('unavailable' in outcome) {
    if (outcome.pending !== undefined) {
      return {problem: outcome.unavailable, pending: outcome.pending.then(readMermaidDrawing)};
    }
    return {problem: outcome.unavailable};
  }
  if ('svg' in outcome) {
    return outcome;
  }
  return {problem: outcome.problem};
}

/** The deadline reports a stall without abandoning a renderer that cannot be cancelled. */
async function raceDeadline<T>(drawing: Promise<T>): Promise<T | undefined> {
  const timer: {id: ReturnType<typeof setTimeout> | undefined} = {id: undefined};
  const deadline = new Promise<undefined>(resolve => {
    timer.id = setTimeout(() => resolve(undefined), DIAGRAM_DEADLINE_MS);
  });
  try {
    return await Promise.race([drawing, deadline]);
  } finally {
    clearTimeout(timer.id);
  }
}

function checkIsLoadFailure(error: unknown): boolean {
  return error instanceof TypeError && LOAD_FAILURE_PATTERNS.some(pattern => pattern.test(error.message));
}

/**
 * Mermaid's error in the app's words, with the diagram line it names, counted from 1. Mermaid places
 * a diagram that ends too soon past its last line, so the line is held to the last one with text.
 */
function describeMermaidError(error: unknown, source: string): DiagramProblem {
  const message = error instanceof Error ? error.message : '';
  const named = /on line (\d+)/i.exec(message)?.[1];
  if (message.includes('Edge limit exceeded')) {
    return {problem: `Mermaid can’t draw more than ${MAX_EDGES} edges.`, line: undefined};
  }
  if (named === undefined) {
    return {problem: 'Mermaid can’t draw this diagram. Check its diagram type and syntax.', line: undefined};
  }
  const lastLine = source.trimEnd().split('\n').length;
  const line = Math.min(Number(named), lastLine);
  return {problem: `Mermaid can’t read line ${line} of this diagram.`, line};
}
