import {PALETTE} from '@typerionlabs/ui/palette';
import type {ColorScheme} from '@typerionlabs/ui/palette';
import mermaid from 'mermaid';

import {computeDiagramSourceProblem, MAX_DIAGRAM_SOURCE_LENGTH} from '#/diagramLimits.ts';
import {sanitizeDiagramSvg} from '#/diagramSvg.ts';
import type {DiagramDrawing, DiagramProblem} from '#/textTemplate.ts';

/*
 * Constants.
 */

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
export function drawMermaid(source: string, theme: ColorScheme): Promise<DiagramDrawing> {
  if (source.length > MAX_DIAGRAM_SOURCE_LENGTH) {
    return Promise.resolve({problem: computeDiagramSourceProblem()});
  }
  const pending = scheduler.queue.then(async () => {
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
      const drawn = await mermaid.render(id, source);
      return {svg: sanitizeDiagramSvg(drawn.svg)};
    } catch (error) {
      return {problem: describeMermaidError(error, source).problem};
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  });
  scheduler.queue = pending.catch(() => undefined);
  return pending;
}

/**
 * Why Mermaid can't read `source`, in the words its drawing would show, or `undefined` when it can.
 * @sideEffect Takes a turn in Mermaid's queue.
 */
export function checkMermaid(source: string): Promise<DiagramProblem | undefined> {
  if (source.length > MAX_DIAGRAM_SOURCE_LENGTH) {
    return Promise.resolve({problem: computeDiagramSourceProblem(), line: undefined});
  }
  const pending = scheduler.queue.then(async () => {
    try {
      await mermaid.parse(source);
      return undefined;
    } catch (error) {
      return describeMermaidError(error, source);
    }
  });
  scheduler.queue = pending.catch(() => undefined);
  return pending;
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
