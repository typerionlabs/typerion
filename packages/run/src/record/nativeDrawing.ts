import {createHash} from 'node:crypto';

import {computeDrawingEligibility, readDrawnContent} from '@typerionlabs/run/drawing-guard';
import type {DrawingLayout, DrawingProof, DrawnContent} from '@typerionlabs/run/drawing-guard';
import {readRecordedFigure} from '@typerionlabs/runtime/recorded-figures';
import {
  FIGURE_PADDING,
  RECORDED_DRAWING_APPEARANCES,
  RECORDED_DRAWING_WIDTHS
} from '@typerionlabs/runtime/recording';
import type {RecordedNativeDrawing} from '@typerionlabs/runtime/recording';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '@typerionlabs/runtime/theme';
import type {Frame, Page, Route} from 'playwright-core';

/*
 * Types.
 */

export type RecordedPicture = {
  readonly native: RecordedNativeDrawing;
  readonly image: {readonly hash: string; readonly description: string} | undefined;
};

type Appearance = (typeof RECORDED_DRAWING_APPEARANCES)[number];
type NativeCapture = {
  readonly markup: string;
  readonly width: number;
  readonly height: number;
  readonly weights: readonly ('400' | '600')[];
  readonly hasUnsupportedFont: boolean;
  readonly hasFixedViewport: boolean;
  readonly hasExternalResources: boolean;
};

type CapturedAppearance = {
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
};

type CapturedFont = {
  readonly family: typeof CHART_FONT_FAMILY;
  readonly weight: '400' | '600';
  readonly hash: string;
  readonly encoded: string;
  readonly url: string;
  readonly fulfill: (route: Route) => Promise<void>;
};

/*
 * Constants.
 */

const CAPTURE_WIDTH = 1000;
const COMPOSITIONS = ['facet', 'repeat', 'concat', 'hconcat', 'vconcat'] as const;
const EXPRESSION_FIELDS = ['expr', 'signal', 'calculate', 'labelExpr'] as const;

/** Saved pictures are optional, bounded additions to the original figure asset. */
const MAX_PICTURE_BYTES = 256 * 1024;
const RASTER_SCALE = 2;

/*
 * Helpers.
 */

/**
 * Records the renderer's SVG without reimplementing its layout.
 * `all` applies source admission to declarative figures whose upstream data needs certification too.
 * @sideEffect Paints appearances, embeds shipped faces, and checks first/live/settled ink at every width.
 */
export async function recordNativeDrawing(
  page: Page,
  specJson: string | undefined,
  assets: Map<string, string>,
  paint: (
    width: number,
    appearance: (typeof RECORDED_DRAWING_APPEARANCES)[number]
  ) => Promise<{readonly frame: Frame; readonly description: string}>,
  admission:
    | {readonly isEligible: true}
    | Extract<RecordedNativeDrawing['eligibility'], {isEligible: false}> = {isEligible: true},
  admissionScope: 'imperative' | 'all' = 'imperative'
): Promise<RecordedPicture & {readonly proofs: readonly DrawingProof[]}> {
  const preview = await (page.context().browser() ?? page.context()).newPage();
  const closePreview = (): void => {
    void preview.close().catch(() => undefined);
  };
  page.once('close', closePreview);
  const captureAssets = specJson === undefined ? new Map<string, string>() : assets;
  let fonts: readonly CapturedFont[] | undefined;
  try {
    const captures = await RECORDED_DRAWING_APPEARANCES.reduce(
      async (previous, appearance) => {
        const completed = await previous;
        const {frame, description} = await paint(CAPTURE_WIDTH, appearance);
        const capture = await frame.evaluate(readNativeSvg, CHART_FONT_FAMILY);
        if (fonts === undefined && capture.weights.length > 0) {
          fonts = await captureChartFonts(frame);
          for (const font of fonts) {
            await page.route(font.url, font.fulfill);
          }
        }
        const faces = capture.weights.map(weight => {
          const face = fonts?.find(face => face.weight === weight);
          if (face === undefined) {
            throw new Error('The native drawing requested an unshipped font weight.');
          }
          return face;
        });
        const fontCss = faces
          .map(
            face =>
              `@font-face{font-family:'${face.family}';font-weight:${face.weight};src:url(data:font/woff2;base64,${face.encoded}) format('woff2')}`
          )
          .join('');
        const markup = capture.markup.replace('>', `><style>${fontCss}</style>`);
        const hash = await storeDrawing(captureAssets, markup);
        return [...completed, {appearance, capture, description, markup, hash, faces}];
      },
      Promise.resolve([] as readonly CapturedAppearance[])
    );
    const base = captures[0]!;
    const layout = computeNativeLayout(captures, specJson, admission, admissionScope);
    const markup =
      layout === 'intrinsic-svg' ? await computeAppearanceMarkup(page, captures, base.capture) : undefined;
    const proofs =
      markup === undefined
        ? []
        : await proveDrawing(preview, markup, base.capture, captures, async (width, appearance) => {
            const {frame} = await paint(width, appearance);
            const live = await readDrawnContent(frame);
            await frame.evaluate(
              () =>
                new Promise<void>(resolve =>
                  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
                )
            );
            const settled = await readDrawnContent(frame);
            return {live, settled};
          });
    const verified = computeDrawingEligibility(layout, proofs);
    const picture =
      verified.isEligible && markup !== undefined
        ? await choosePicture(page, captures, base.capture, markup, specJson)
        : undefined;
    const eligibility =
      verified.isEligible && picture === undefined
        ? {isEligible: false as const, reason: 'byte-budget' as const}
        : verified;
    const native: RecordedNativeDrawing = {
      version: 1,
      layout: specJson === undefined && base.capture.hasFixedViewport ? 'fixed' : undefined,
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
      appearances:
        specJson === undefined
          ? undefined
          : (Object.fromEntries(
              captures.map(capture => [capture.appearance, capture.hash])
            ) as RecordedNativeDrawing['appearances']),
      eligibility
    };
    if (!eligibility.isEligible || picture === undefined) {
      return {native, image: undefined, proofs};
    }
    const hash = await storeDrawing(assets, picture);
    return {
      native: {
        ...native,
        appearances:
          native.appearances ??
          (Object.fromEntries(
            RECORDED_DRAWING_APPEARANCES.map(appearance => [appearance, hash])
          ) as RecordedNativeDrawing['appearances'])
      },
      image: {hash, description: base.description},
      proofs
    };
  } finally {
    page.off('close', closePreview);
    try {
      await releaseChartFonts(page, fonts);
    } finally {
      await preview.close();
    }
  }
}

/**
 * Every width and appearance's proof, in order. `paintLive` paints a fresh live frame and reads it as it
 * first reports and once settled. A reader's first paint from `markup` is then read in `preview`, a page of
 * its own, while the next live frame paints, so each proof's two documents still open fresh and alone.
 * @sideEffect Paints through `paintLive`, and opens a fresh preview document for each proof.
 */
async function proveDrawing(
  preview: Page,
  markup: string,
  capture: NativeCapture,
  captures: readonly CapturedAppearance[],
  paintLive: (
    width: number,
    appearance: Appearance
  ) => Promise<{readonly live: DrawnContent; readonly settled: DrawnContent}>
): Promise<readonly DrawingProof[]> {
  const proofs: Promise<DrawingProof>[] = [];
  // `let` for the preview queue's tail: each first paint waits for the one before it in the same page.
  let previewTail: Promise<unknown> = Promise.resolve();
  for (const {appearance} of captures) {
    for (const width of RECORDED_DRAWING_WIDTHS) {
      const {live, settled} = await paintLive(width, appearance);
      const proof = previewTail.then(async () => {
        const first = await readFirstPaint(preview, markup, capture, width, appearance, live.frame.height);
        return {appearance, width, first, live, settled};
      });
      // A failure surfaces through `Promise.all` below, and a stopped capture leaves the rest unread.
      proof.catch(() => undefined);
      previewTail = proof;
      proofs.push(proof);
    }
  }
  return Promise.all(proofs);
}

/** @sideEffect Opens a fresh document in `preview` at `width` and `appearance`, and reads its first paint. */
async function readFirstPaint(
  preview: Page,
  markup: string,
  capture: NativeCapture,
  width: number,
  appearance: Appearance,
  height: number
): Promise<DrawnContent> {
  await preview.setViewportSize({width: Math.ceil(width), height: Math.ceil(height)});
  await preview.emulateMedia({
    colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
    contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
    forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
  });
  // A reader opens at this width, without a previous proof's resized paint surface.
  await preview.goto('about:blank');
  await preview.setContent(computePreviewDocument(markup, width, capture));
  return readDrawnContent(preview);
}

/**
 * Fresh proof frames use the same shipped bytes embedded in their saved picture.
 * @sideEffect Reads both faces through routed browser requests and prepares page-local snapshots.
 */
async function captureChartFonts(frame: Frame): Promise<readonly CapturedFont[]> {
  return Promise.all(
    CHART_FONT_FACES.map(async face => {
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
        weight: face.weight,
        hash: hashText(bytes),
        encoded: bytes.toString('base64'),
        url: new URL(face.path, frame.url()).href,
        fulfill: (route: Route) => route.fulfill({contentType: 'font/woff2', body: bytes})
      };
    })
  );
}

/** @sideEffect Removes only this capture's font overrides, unless its painter already closed. */
async function releaseChartFonts(page: Page, fonts: readonly CapturedFont[] | undefined): Promise<void> {
  if (page.isClosed() || fonts === undefined) {
    return;
  }
  for (const font of fonts) {
    await page.unroute(font.url, font.fulfill);
  }
}

function computeNativeLayout(
  captures: readonly CapturedAppearance[],
  specJson: string | undefined,
  admission: {readonly isEligible: true} | Extract<RecordedNativeDrawing['eligibility'], {isEligible: false}>,
  admissionScope: 'imperative' | 'all'
): DrawingLayout {
  const refusal = computeAdmissionLayout(specJson, admission, admissionScope);
  if (refusal !== undefined) {
    return refusal;
  }
  if (captures.some(({capture}) => capture.hasExternalResources)) {
    return 'live-data';
  }
  if (specJson === undefined && captures.some(({capture}) => !capture.hasFixedViewport)) {
    return 'unsupported-drawing';
  }
  if (captures.some(({capture}) => capture.hasUnsupportedFont)) {
    return 'unsupported-font';
  }
  return specJson === undefined ? 'intrinsic-svg' : classifyDrawing(JSON.parse(specJson));
}

function computeAdmissionLayout(
  specJson: string | undefined,
  admission: {readonly isEligible: true} | Extract<RecordedNativeDrawing['eligibility'], {isEligible: false}>,
  scope: 'imperative' | 'all'
): DrawingLayout | undefined {
  if (admission.isEligible) {
    return undefined;
  }
  if (specJson !== undefined && scope === 'imperative') {
    return undefined;
  }
  return admission.reason === 'drawing-mismatch' ? 'unsupported-drawing' : admission.reason;
}

/** @sideEffect Rasterizes the verified drawing at two pixels per CSS pixel when that saves bytes. */
async function choosePicture(
  page: Page,
  captures: readonly CapturedAppearance[],
  capture: NativeCapture,
  vector: string,
  specJson: string | undefined
): Promise<string | undefined> {
  if (specJson !== undefined) {
    return vector;
  }
  const rasterized = new Map<string, string>();
  for (const {hash, markup, appearance} of captures) {
    if (rasterized.has(hash)) {
      continue;
    }
    await page.emulateMedia({
      colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
      contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
      forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
    });
    const png = await page.evaluate(
      async ({markup, width, height, scale}) => {
        const image = new Image();
        image.src = `data:image/svg+xml,${encodeURIComponent(markup)}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(width * scale);
        canvas.height = Math.ceil(height * scale);
        const context = canvas.getContext('2d');
        if (context === null) {
          throw new Error('The picture recorder could not open its raster surface.');
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
      },
      {...capture, markup, scale: RASTER_SCALE}
    );
    rasterized.set(
      hash,
      `<svg xmlns="http://www.w3.org/2000/svg" width="${capture.width}" height="${capture.height}" viewBox="0 0 ${capture.width} ${capture.height}"><image width="100%" height="100%" href="${png}"/></svg>`
    );
  }
  const raster = await computeAppearanceMarkup(
    page,
    captures.map(item => ({
      ...item,
      markup: rasterized.get(item.hash)!
    })),
    capture
  );
  const picture = Buffer.byteLength(vector) <= Buffer.byteLength(raster) ? vector : raster;
  return Buffer.byteLength(picture) <= MAX_PICTURE_BYTES ? picture : undefined;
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
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // Vega names its paint servers by the frame's whole address. A fragment names the same one without
  // tying the record to the origin and port it was drawn at.
  const ownAddress = `url(${location.href.slice(0, location.href.length - location.hash.length)}#`;
  const ownReferences = [clone, ...clone.querySelectorAll('*')]
    .flatMap(element => Array.from(element.attributes))
    .filter(attribute => attribute.value.includes(ownAddress));
  for (const attribute of ownReferences) {
    attribute.value = attribute.value.replaceAll(ownAddress, 'url(#');
  }
  const style = getComputedStyle(svg);
  clone.style.color = style.color;
  clone.style.textRendering = style.textRendering;
  clone.style.setProperty('--paper', style.getPropertyValue('--paper'));
  clone.style.forcedColorAdjust = 'none';
  const box = svg.getBoundingClientRect();
  const width = svg.width.baseVal.value;
  const height = svg.height.baseVal.value;
  const localReference = /^(?:#|data:)/i;
  const checkIsExternal = (reference: string | null | undefined): boolean =>
    reference !== null && !localReference.test((reference ?? '').trim().replace(/^['"]|['"]$/g, ''));
  const hasExternalResources =
    Array.from(clone.querySelectorAll('*')).some(element =>
      checkIsExternal(element.getAttribute('href') ?? element.getAttribute('xlink:href'))
    ) ||
    Array.from(clone.outerHTML.matchAll(/url\(([^)]*)\)|@import\b/gi)).some(match =>
      checkIsExternal(match[1])
    );
  const checkIsFixedLength = (length: SVGAnimatedLength): boolean =>
    length.baseVal.value > 0 && length.baseVal.unitType !== SVGLength.SVG_LENGTHTYPE_PERCENTAGE;
  const hasFixedViewport =
    checkIsFixedLength(svg.width) &&
    checkIsFixedLength(svg.height) &&
    !/@media|@container|animation|transition/i.test(svg.outerHTML);
  return {
    markup: new XMLSerializer().serializeToString(clone),
    width: width > 0 ? width : box.width,
    height: height > 0 ? height : box.height,
    weights,
    hasUnsupportedFont,
    hasFixedViewport,
    hasExternalResources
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
