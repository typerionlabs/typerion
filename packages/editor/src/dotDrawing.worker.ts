import {PALETTE} from '@typerionlabs/ui/palette';
import {instance} from '@viz-js/viz';
import * as v from 'valibot';

import {
  computeDotProblem,
  computeDotSvgProblem,
  MAX_DOT_SVG_LENGTH,
  dotReplySchema,
  dotRequestSchema
} from '#/dotProtocol.ts';
import type {DotReply, DotRequest} from '#/dotProtocol.ts';

/*
 * Constants.
 */

const FONT_FAMILY = 'Typerion Sans, system-ui, sans-serif';
const FONT_SIZE = 14;
const scope = globalThis as unknown as {
  addEventListener(type: 'message', receive: (event: MessageEvent<unknown>) => void): void;
  postMessage(reply: DotReply): void;
  close(): void;
};

/*
 * Script.
 */

scope.addEventListener('message', event => {
  void draw(event.data).then(reply => {
    const parsed = v.safeParse(dotReplySchema, reply);
    scope.postMessage(
      parsed.success ? parsed.output : {type: 'problem', problem: computeDotProblem(parsed.issues, 'reply')}
    );
    scope.close();
  });
});

/*
 * Helpers.
 */

async function draw(input: unknown): Promise<DotReply> {
  const parsed = v.safeParse(dotRequestSchema, input);
  if (!parsed.success) {
    return {type: 'problem', problem: computeDotProblem(parsed.issues, 'request')};
  }
  try {
    return await render(parsed.output);
  } catch {
    return {type: 'unavailable', problem: 'Graphviz could not complete this diagram.'};
  }
}

async function render(request: DotRequest): Promise<DotReply> {
  const viz = await instance();
  const colors = PALETTE[request.theme];
  const font = {fontname: 'Verdana', fontsize: FONT_SIZE, fontcolor: colors.text};
  const drawn = viz.render(request.source, {
    format: 'svg',
    graphAttributes: {...font, bgcolor: 'transparent', color: colors.textMuted},
    nodeAttributes: {
      ...font,
      color: colors.textMuted,
      fillcolor: colors.codeBg,
      style: 'filled',
      shape: 'box'
    },
    edgeAttributes: {...font, color: colors.textMuted}
  });
  if (drawn.status !== 'success') {
    const message = drawn.errors.find(error => error.level === 'error')?.message ?? '';
    const line = /syntax error in line (\d+)/.exec(message)?.[1];
    if (line === undefined) {
      return {type: 'problem', problem: 'Graphviz can’t draw this diagram. Check its syntax and attributes.'};
    }
    return {
      type: 'problem',
      problem: `Graphviz can’t read line ${line} of this diagram.`,
      line: Number(line)
    };
  }
  if (drawn.output.length > MAX_DOT_SVG_LENGTH) {
    return oversizedDrawing();
  }
  const svg = drawn.output.replaceAll('font-family="Verdana"', `font-family="${FONT_FAMILY}"`);
  return svg.length > MAX_DOT_SVG_LENGTH ? oversizedDrawing() : {type: 'drawing', svg};
}

function oversizedDrawing(): DotReply {
  return {
    type: 'problem',
    problem: computeDotSvgProblem()
  };
}
