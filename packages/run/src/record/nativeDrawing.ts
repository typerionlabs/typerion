import {createHash} from 'node:crypto';

import {computeDrawingEligibility, readDrawnContent} from '@typerionlabs/run/drawing-guard';
import type {DrawingLayout, DrawingProof} from '@typerionlabs/run/drawing-guard';
import {readRecordedFigure} from '@typerionlabs/runtime/recorded-figures';
import {
  FIGURE_PADDING,
  RECORDED_DRAWING_APPEARANCES,
  RECORDED_DRAWING_WIDTHS
} from '@typerionlabs/runtime/recording';
import type {RecordedNativeDrawing} from '@typerionlabs/runtime/recording';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '@typerionlabs/runtime/theme';
import type {Frame, Page} from 'playwright-core';

/*
 * Types.
 */

type Appearance = (typeof RECORDED_DRAWING_APPEARANCES)[number];
type NativeCapture = {
  readonly markup: string;
  readonly width: number;
  readonly height: number;
  readonly weights: readonly ('400' | '600')[];
  readonly hasUnsupportedFont: boolean;
};

/*
 * Constants.
 */

const CAPTURE_WIDTH = 1000;
const COMPOSITIONS = ['facet', 'repeat', 'concat', 'hconcat', 'vconcat'] as const;
const EXPRESSION_FIELDS = ['expr', 'signal', 'calculate', 'labelExpr'] as const;

/*
 * Helpers.
 */

/**
 * Records the renderer's SVG, never a reimplementation of Vega or Altair in the recorder.
 * @sideEffect Paints appearances, embeds shipped faces, and checks first/live/settled ink at every width.
 */
export async function recordNativeDrawing(
  page: Page,
  specJson: string,
  assets: Map<string, string>,
  paint: (
    width: number,
    appearance: (typeof RECORDED_DRAWING_APPEARANCES)[number]
  ) => Promise<{readonly frame: Frame; readonly description: string}>
): Promise<{
  readonly native: RecordedNativeDrawing;
  readonly image: {readonly hash: string; readonly description: string} | undefined;
  readonly proofs: readonly DrawingProof[];
}> {
  const preview = await (page.context().browser() ?? page.context()).newPage();
  try {
    const captures = await RECORDED_DRAWING_APPEARANCES.reduce(
      async (previous, appearance) => {
        const completed = await previous;
        const {frame, description} = await paint(CAPTURE_WIDTH, appearance);
        const capture = await frame.evaluate(readNativeSvg, CHART_FONT_FAMILY);
        const faces = await Promise.all(
          capture.weights.map(async weight => {
            const face = CHART_FONT_FACES.find(face => face.weight === weight);
            if (face === undefined) {
              throw new Error('The native drawing requested an unshipped font weight.');
            }
            // Browser requests retain the recorder's routed egress, including service-bound fonts.
            const data = await frame.evaluate(async path => {
              const response = await fetch(path);
              if (!response.ok) {
                throw new Error('The native drawing could not read its shipped font.');
              }
              return Array.from(new Uint8Array(await response.arrayBuffer()));
            }, face.path);
            const bytes = Buffer.from(data);
            return {
              family: CHART_FONT_FAMILY as typeof CHART_FONT_FAMILY,
              weight,
              hash: hashText(bytes),
              encoded: bytes.toString('base64')
            };
          })
        );
        const fontCss = faces
          .map(
            face =>
              `@font-face{font-family:'${face.family}';font-weight:${face.weight};src:url(data:font/woff2;base64,${face.encoded}) format('woff2')}`
          )
          .join('');
        const markup = capture.markup.replace('>', `><style>${fontCss}</style>`);
        const hash = await storeDrawing(assets, markup);
        return [...completed, {appearance, capture, description, markup, hash, faces}];
      },
      Promise.resolve(
        [] as readonly {
          readonly appearance: Appearance;
          readonly capture: NativeCapture;
          readonly description: string;
          readonly markup: string;
          readonly hash: string;
          readonly faces: readonly {
            readonly family: typeof CHART_FONT_FAMILY;
            readonly weight: '400' | '600';
            readonly hash: string;
          }[];
        }[]
      )
    );
    const base = captures[0]!;
    const layout = captures.some(({capture}) => capture.hasUnsupportedFont)
      ? 'unsupported-font'
      : classifyDrawing(JSON.parse(specJson));
    const markup =
      layout === 'intrinsic-svg' ? await computeAppearanceMarkup(page, captures, base.capture) : undefined;
    const proofs =
      markup !== undefined
        ? await captures.reduce(
            async (previous, {appearance}) => {
              const completed = await previous;
              const appearanceProofs = await RECORDED_DRAWING_WIDTHS.reduce(
                async (previous, width) => {
                  const completed = await previous;
                  const {frame} = await paint(width, appearance);
                  const live = await readDrawnContent(frame);
                  await frame.evaluate(
                    () =>
                      new Promise<void>(resolve =>
                        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
                      )
                  );
                  const settled = await readDrawnContent(frame);
                  await preview.setViewportSize({
                    width: Math.ceil(width),
                    height: Math.ceil(live.frame.height)
                  });
                  await preview.emulateMedia({
                    colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
                    contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
                    forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
                  });
                  await preview.setContent(computePreviewDocument(markup, width, base.capture));
                  const first = await readDrawnContent(preview);
                  return [...completed, {appearance, width, first, live, settled}];
                },
                Promise.resolve([] as readonly DrawingProof[])
              );
              return [...completed, ...appearanceProofs];
            },
            Promise.resolve([] as readonly DrawingProof[])
          )
        : [];
    const eligibility = computeDrawingEligibility(layout, proofs);
    const native: RecordedNativeDrawing = {
      version: 1,
      envelope: {
        padding: FIGURE_PADDING,
        align: 'center',
        width: 'intrinsic-cap',
        height: 'aspect-ceil',
        intrinsicWidth: base.capture.width,
        intrinsicHeight: base.capture.height
      },
      fonts: [
        ...new Map(
          captures
            .flatMap(capture => capture.faces)
            .map(face => [face.weight, {family: face.family, weight: face.weight, hash: face.hash}])
        ).values()
      ],
      appearances: Object.fromEntries(
        captures.map(capture => [capture.appearance, capture.hash])
      ) as RecordedNativeDrawing['appearances'],
      eligibility
    };
    if (!eligibility.isEligible) {
      return {native, image: undefined, proofs};
    }
    return {
      native,
      image: {hash: await storeDrawing(assets, markup!), description: base.description},
      proofs
    };
  } finally {
    await preview.close();
  }
}

/** Classifies declarative, self-contained fixed layouts for the drawn-content guard. */
export function classifyDrawing(spec: Record<string, unknown>): DrawingLayout {
  if (typeof spec.width !== 'number' || !Number.isFinite(spec.width) || spec.width <= 0) {
    return 'responsive-layout';
  }
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) {
      return value.every(visit);
    }
    if (typeof value !== 'object' || value === null) {
      return true;
    }
    const node = value as Record<string, unknown>;
    if (
      checkHasResponsiveLayout(node) ||
      checkHasUnverifiedContent(node) ||
      checkHasLocalTime(node) ||
      checkHasResponsiveLegend(node)
    ) {
      return false;
    }
    return Object.entries(node).every(
      ([key, child]) => key === 'data' || key === 'datasets' || key === 'tooltip' || visit(child)
    );
  };
  return visit(spec) ? 'intrinsic-svg' : 'responsive-layout';
}

function checkHasResponsiveLayout(node: Record<string, unknown>): boolean {
  const data = node.data as Record<string, unknown> | undefined;
  return (
    data?.url !== undefined ||
    COMPOSITIONS.some(key => node[key] !== undefined) ||
    node.width === 'container' ||
    node.height === 'container' ||
    (node.autosize !== undefined && node.autosize !== 'pad' && node.autosize !== 'none')
  );
}

function checkHasUnverifiedContent(node: Record<string, unknown>): boolean {
  const mark = node.mark as string | {readonly type?: string} | undefined;
  const markType = typeof mark === 'string' ? mark : mark?.type;
  return (
    markType === 'image' ||
    EXPRESSION_FIELDS.some(key => node[key] !== undefined) ||
    typeof node.filter === 'string' ||
    typeof node.test === 'string'
  );
}

function checkHasLocalTime(node: Record<string, unknown>): boolean {
  const scale = node.scale as Record<string, unknown> | undefined;
  return node.type === 'temporal' && scale?.type !== 'utc';
}

function checkHasResponsiveLegend(node: Record<string, unknown>): boolean {
  const encoding = node.encoding as Record<string, unknown> | undefined;
  if (encoding === undefined) {
    return false;
  }
  return ['color', 'fill', 'stroke', 'size', 'shape', 'opacity'].some(channel => {
    const field = encoding[channel] as Record<string, unknown> | undefined;
    const legend = field?.legend as Record<string, unknown> | null | undefined;
    return (
      field?.field !== undefined &&
      legend !== null &&
      (legend?.orient === undefined || legend.columns === undefined)
    );
  });
}

/** @sideEffect Reads the final SVG and its used fonts without putting author markup in the host. */
function readNativeSvg(fontFamily: string): NativeCapture {
  const svg = document.querySelector<SVGSVGElement>('[data-display] svg');
  if (svg === null) {
    throw new Error('The native figure painter found no SVG.');
  }
  const text = Array.from(svg.querySelectorAll('text'));
  const faces = text.map(element => {
    const style = getComputedStyle(element);
    return {
      family: style.fontFamily.split(',')[0]?.replaceAll(/["']/g, '').trim(),
      weight: Number.parseInt(style.fontWeight, 10) > 500 ? ('600' as const) : ('400' as const)
    };
  });
  // Basic Latin stays in the shipped face rather than borrowing a reader's system font.
  const hasUnsupportedFont = text.some(
    (element, index) =>
      faces[index]!.family !== fontFamily || /[^\u0020-\u007e]/u.test(element.textContent ?? '')
  );
  const weights = [...new Set(faces.filter(face => face.family === fontFamily).map(face => face.weight))];
  return {
    markup: new XMLSerializer().serializeToString(svg),
    width: svg.width.baseVal.value,
    height: svg.height.baseVal.value,
    weights,
    hasUnsupportedFont
  };
}

function computePreviewDocument(markup: string, width: number, capture: NativeCapture): string {
  const padding = 2 * FIGURE_PADDING;
  const height = Math.ceil(
    padding + (Math.min(width - padding, capture.width) * capture.height) / capture.width
  );
  return `<!doctype html><style>:root{color-scheme:light dark}body{box-sizing:border-box;margin:0;width:${width}px;height:${height}px;padding:${FIGURE_PADDING}px}img{display:block;max-width:100%;height:auto;margin-inline:auto}</style><img src="data:image/svg+xml;base64,${Buffer.from(markup).toString('base64')}">`;
}

/** @sideEffect Adds a validated, content-addressed SVG figure to the record. */
async function storeDrawing(assets: Map<string, string>, markup: string): Promise<string> {
  const json = JSON.stringify({kind: 'svg', markup});
  const hash = hashText(json);
  await readRecordedFigure(hash, json);
  assets.set(hash, json);
  return hash;
}

function hashText(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** @sideEffect Scopes paint servers in an off-DOM SVG document, keeping appearances independent. */
async function computeAppearanceMarkup(
  page: Page,
  captures: readonly {readonly appearance: Appearance; readonly hash: string; readonly markup: string}[],
  capture: NativeCapture
): Promise<string> {
  const groups = [...new Set(captures.map(capture => capture.hash))].map(hash => {
    const matching = captures.filter(capture => capture.hash === hash);
    return {hash, modes: matching.map(capture => capture.appearance), markup: matching[0]!.markup};
  });
  const rules =
    '.appearance{display:none}.light{display:inline}@media(prefers-color-scheme:dark){.light{display:none}.dark{display:inline}}@media(prefers-contrast:more){.light,.dark{display:none}.more-light{display:inline}}@media(prefers-contrast:more) and (prefers-color-scheme:dark){.more-light{display:none}.more-dark{display:inline}}@media(forced-colors:active){.appearance{display:none}.forced-light{display:inline}}@media(forced-colors:active) and (prefers-color-scheme:dark){.forced-light{display:none}.forced-dark{display:inline}}';
  return page.evaluate(
    ({groups, rules, width, height}) => {
      const svgDocument = document.implementation.createDocument('http://www.w3.org/2000/svg', 'svg');
      const root = svgDocument.documentElement;
      root.setAttribute('width', String(width));
      root.setAttribute('height', String(height));
      root.setAttribute('viewBox', `0 0 ${width} ${height}`);
      const style = svgDocument.createElementNS(root.namespaceURI, 'style');
      style.textContent = rules;
      root.append(style);
      const urlAttributes = new Set([
        'fill',
        'stroke',
        'clip-path',
        'filter',
        'mask',
        'marker-start',
        'marker-mid',
        'marker-end',
        'cursor',
        'style'
      ]);
      const idAttributes = new Set([
        'aria-labelledby',
        'aria-describedby',
        'aria-controls',
        'aria-owns',
        'aria-flowto',
        'aria-activedescendant',
        'aria-details',
        'aria-errormessage'
      ]);
      const scopeAttribute = (attribute: Attr, identifiers: ReadonlyMap<string, string>): void => {
        if (attribute.localName === 'id') {
          attribute.value = identifiers.get(attribute.value)!;
        } else if (attribute.localName === 'href' && attribute.value.startsWith('#')) {
          attribute.value = `#${identifiers.get(attribute.value.slice(1)) ?? attribute.value.slice(1)}`;
        } else if (idAttributes.has(attribute.localName)) {
          attribute.value = attribute.value
            .split(/\s+/u)
            .map(id => identifiers.get(id) ?? id)
            .join(' ');
        } else if (urlAttributes.has(attribute.localName)) {
          attribute.value = attribute.value.replace(
            /url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/gu,
            (match, _quote, id: string) => {
              const scoped = identifiers.get(id);
              return scoped === undefined ? match : `url(#${scoped})`;
            }
          );
        }
      };
      for (const group of groups) {
        const drawing = new DOMParser().parseFromString(group.markup, 'image/svg+xml').documentElement;
        const elements = [drawing, ...drawing.querySelectorAll('*')];
        const identifiers = new Map<string, string>();
        for (const element of elements) {
          const id = element.getAttribute('id');
          if (id !== null) {
            identifiers.set(id, `drawing-${group.hash}-${id}`);
          }
        }
        for (const element of elements) {
          for (const attribute of element.attributes) {
            scopeAttribute(attribute, identifiers);
          }
        }
        const appearance = svgDocument.createElementNS(root.namespaceURI, 'g');
        appearance.setAttribute('class', `appearance ${group.modes.join(' ')}`);
        appearance.append(svgDocument.importNode(drawing, true));
        root.append(appearance);
      }
      return new XMLSerializer().serializeToString(root);
    },
    {groups, rules, width: capture.width, height: capture.height}
  );
}
