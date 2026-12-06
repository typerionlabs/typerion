import {createHash} from 'node:crypto';

import {
  compareDrawnGeometry,
  computeDrawingEligibility,
  readDrawnContent,
  readDrawnGeometry,
  scaleDrawnGeometry
} from '@typerionlabs/run/drawing-guard';
import type {
  DrawingBox,
  DrawingLayout,
  DrawingProof,
  DrawingWidthCheck,
  DrawnContent,
  DrawnGeometry
} from '@typerionlabs/run/drawing-guard';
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
  readonly image:
    | {
        readonly hash: string;
        readonly description: string;
        /** The box widths a picture that isn't native was taken at. */
        readonly widths?: number[];
      }
    | undefined;
};

type Appearance = (typeof RECORDED_DRAWING_APPEARANCES)[number];

/** A fresh live frame, which `resize` lays out again at another width as a reader's resized window would. */
type LivePaint = {
  readonly frame: Frame;
  readonly description: string;
  readonly resize: (width: number) => Promise<void>;
};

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

/**
 * Widths proven in full, with fresh documents and screenshots of their ink: the widest, where a picture
 * shows at its own size, and the narrowest, where it scales down the most. A fixed-aspect picture only
 * scales between them, which geometry checks confirm at every other width.
 */
const WIDEST_WIDTH = RECORDED_DRAWING_WIDTHS.at(-1)!;
const NARROWEST_WIDTH = RECORDED_DRAWING_WIDTHS[0];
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
  ) => Promise<{
    readonly frame: Frame;
    readonly description: string;
    readonly resize: (width: number) => Promise<void>;
  }>,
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
    const evidence =
      markup === undefined
        ? {proofs: [], checks: []}
        : await proveDrawing(preview, markup, base.capture, captures, paint);
    const {proofs} = evidence;
    const verified = computeDrawingEligibility(layout, proofs, evidence.checks);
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
 * Each appearance's full proof at the widest width, the light appearance's at the narrowest, and a
 * geometry check at every other width for each distinct proven geometry. A full proof reads a fresh
 * live frame as it first reports and once settled, and a reader's fresh first paint from `markup` in
 * `preview`, a page of its own. A geometry check resizes that widest live frame, as a reader's window
 * would, and holds its frame, anchors, type and ticks to the proven drawing scaled into the picture's
 * box at that width.
 * @sideEffect Paints through `paint`, and opens fresh preview documents.
 */
async function proveDrawing(
  preview: Page,
  markup: string,
  capture: NativeCapture,
  captures: readonly CapturedAppearance[],
  paint: (width: number, appearance: Appearance) => Promise<LivePaint>
): Promise<{readonly proofs: readonly DrawingProof[]; readonly checks: readonly DrawingWidthCheck[]}> {
  const proveWidth = async (
    width: number,
    appearance: Appearance
  ): Promise<{readonly proof: DrawingProof; readonly painted: LivePaint}> => {
    const painted = await paint(width, appearance);
    const live = await readDrawnContent(painted.frame);
    await painted.frame.evaluate(
      () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    );
    const settled = await readDrawnContent(painted.frame);
    const first = await readFirstPaint(preview, markup, capture, width, appearance, live.frame.height);
    return {proof: {appearance, width, first, live, settled}, painted};
  };
  const widest = await captures.reduce(
    async (previous, {appearance}) => {
      const completed = await previous;
      const {proof, painted} = await proveWidth(WIDEST_WIDTH, appearance);
      // Appearances whose proven drawings place everything alike scale alike, so one of them is checked.
      const isChecked = completed.checked.some(
        checked => compareDrawnGeometry(checked.live, proof.live).length === 0
      );
      const checks = isChecked ? [] : await checkWidths(preview, markup, capture, painted, proof);
      return {
        proofs: [...completed.proofs, proof],
        checked: isChecked ? completed.checked : [...completed.checked, proof],
        checks: [...completed.checks, ...checks]
      };
    },
    Promise.resolve({
      proofs: [] as readonly DrawingProof[],
      checked: [] as readonly DrawingProof[],
      checks: [] as readonly DrawingWidthCheck[]
    })
  );
  const {proof: narrowest} = await proveWidth(NARROWEST_WIDTH, RECORDED_DRAWING_APPEARANCES[0]);
  return {proofs: [...widest.proofs, narrowest], checks: widest.checks};
}

/**
 * Geometry checks at every width between the full proofs, narrowing one live frame and one reader's
 * first paint from `proof`'s width.
 * @sideEffect Resizes `painted`'s frame and opens one preview document.
 */
async function checkWidths(
  preview: Page,
  markup: string,
  capture: NativeCapture,
  painted: LivePaint,
  proof: DrawingProof
): Promise<readonly DrawingWidthCheck[]> {
  const proven = await painted.frame.evaluate(readDrawingBox);
  const widths = RECORDED_DRAWING_WIDTHS.filter(
    width => width !== WIDEST_WIDTH && width !== NARROWEST_WIDTH
  ).toReversed();
  await openPreview(preview, markup, capture, proof.width, proof.appearance, proof.live.frame.height);
  return widths.reduce(
    async (previous, width) => {
      const completed = await previous;
      await painted.resize(width);
      const live = await readDrawnGeometry(painted.frame);
      const liveBox = await painted.frame.evaluate(readDrawingBox);
      await preview.setViewportSize({width: Math.ceil(width), height: Math.ceil(live.frame.height)});
      const picture = await preview.evaluate(readPictureBox, {
        width,
        height: computePreviewHeight(width, capture)
      });
      const expected = scaleDrawnGeometry(proof.live, proven, picture.image, picture.frame);
      return [
        ...completed,
        {
          appearance: proof.appearance,
          width,
          expected: withDrawingAnchor(expected, picture.image),
          live: withDrawingAnchor(live, liveBox)
        }
      ];
    },
    Promise.resolve([] as readonly DrawingWidthCheck[])
  );
}

/** The drawing's own box joins its anchors, so a drawing that moves or stretches cannot pass. */
function withDrawingAnchor(geometry: DrawnGeometry, box: DrawingBox): DrawnGeometry {
  return {...geometry, anchors: [...geometry.anchors, {kind: 'plot', name: 'drawing', box}]};
}

/** @sideEffect Reads the live drawing's box within its surface. */
function readDrawingBox(): DrawingBox {
  const svg = document.querySelector('[data-display] svg');
  if (svg === null) {
    throw new Error('The native figure painter found no SVG.');
  }
  const body = document.body.getBoundingClientRect();
  const box = svg.getBoundingClientRect();
  return {x: box.x - body.x, y: box.y - body.y, width: box.width, height: box.height};
}

/** @sideEffect Resizes the reader's surface to `width` and reads its picture's box. */
function readPictureBox({width, height}: {readonly width: number; readonly height: number}): {
  readonly frame: {readonly width: number; readonly height: number};
  readonly image: DrawingBox;
} {
  const image = document.querySelector('img');
  if (image === null) {
    throw new Error('The picture preview has no image.');
  }
  document.body.style.width = `${width}px`;
  document.body.style.height = `${height}px`;
  const body = document.body.getBoundingClientRect();
  const box = image.getBoundingClientRect();
  return {
    frame: {width: body.width, height: body.height},
    image: {x: box.x - body.x, y: box.y - body.y, width: box.width, height: box.height}
  };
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
  await openPreview(preview, markup, capture, width, appearance, height);
  return readDrawnContent(preview);
}

/** @sideEffect Opens a fresh document in `preview` at `width` and `appearance`. */
async function openPreview(
  preview: Page,
  markup: string,
  capture: NativeCapture,
  width: number,
  appearance: Appearance,
  height: number
): Promise<void> {
  await preview.setViewportSize({width: Math.ceil(width), height: Math.ceil(height)});
  await preview.emulateMedia({
    colorScheme: appearance.endsWith('dark') ? 'dark' : 'light',
    contrast: appearance.startsWith('more-') ? 'more' : 'no-preference',
    forcedColors: appearance.startsWith('forced-') ? 'active' : 'none'
  });
  // A reader opens at this width, without a previous proof's resized paint surface.
  await preview.goto('about:blank');
  await preview.setContent(computePreviewDocument(markup, width, capture));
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

/** The reader's reserved height for the picture at `width`: its padding and its scaled drawing. */
function computePreviewHeight(width: number, capture: NativeCapture): number {
  const padding = 2 * FIGURE_PADDING;
  return Math.ceil(padding + (Math.min(width - padding, capture.width) * capture.height) / capture.width);
}

function computePreviewDocument(markup: string, width: number, capture: NativeCapture): string {
  const height = computePreviewHeight(width, capture);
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
