import {RECORDED_DRAWING_APPEARANCES, RECORDED_DRAWING_WIDTHS} from '@typerionlabs/runtime/recording';
import type {RecordedNativeDrawing} from '@typerionlabs/runtime/recording';
import type {Frame, Page} from 'playwright-core';

/*
 * Types.
 */

export type DrawingBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type DrawingAnchor = {
  readonly kind: 'plot' | 'legend' | 'text';
  readonly name: string;
  readonly box: DrawingBox;
  readonly fontSize?: number;
};

export type DrawnContent = {
  readonly frame: {readonly width: number; readonly height: number};
  readonly ink: DrawingBox | undefined;
  readonly anchors: readonly DrawingAnchor[];
  readonly tickCount: number;
};

/** What a surface shows apart from its ink, which only a screenshot reads. */
export type DrawnGeometry = Omit<DrawnContent, 'ink'>;

export type DrawingProof = {
  readonly appearance: (typeof RECORDED_DRAWING_APPEARANCES)[number];
  readonly width: number;
  readonly first: DrawnContent;
  readonly live: DrawnContent;
  readonly settled: DrawnContent;
};

/**
 * A width checked by geometry alone: the live drawing resized to `width`, against its proven drawing
 * scaled to the box the saved picture takes there.
 */
export type DrawingWidthCheck = {
  readonly appearance: (typeof RECORDED_DRAWING_APPEARANCES)[number];
  readonly width: number;
  readonly expected: DrawnGeometry;
  readonly live: DrawnGeometry;
};

export type DrawingLayout =
  | 'intrinsic-svg'
  | Exclude<Extract<RecordedNativeDrawing['eligibility'], {isEligible: false}>['reason'], 'drawing-mismatch'>;

type SvgImage = {
  readonly source: string;
  readonly intrinsicWidth: number;
  readonly intrinsicHeight: number;
  readonly box: DrawingBox;
  readonly fit: string;
};

/*
 * Constants.
 */

/** Antialiasing may move an ink edge by one CSS pixel, but never a tick or a word. */
const PIXEL_TOLERANCE = 1;
const FONT_TOLERANCE = 0.1;

/*
 * Helpers.
 */

/** Differences in painted geometry, not layout-shift scores or whole-image similarity. */
export function compareDrawnContent(first: DrawnContent, live: DrawnContent): readonly string[] {
  return [...compareDrawnGeometry(first, live), ...compareInk(first.ink, live.ink)];
}

/** Differences in frame, anchors, type and ticks, the parts of a drawing its layout places. */
export function compareDrawnGeometry(first: DrawnGeometry, live: DrawnGeometry): readonly string[] {
  return [
    ...compareBox('frame', {x: 0, y: 0, ...first.frame}, {x: 0, y: 0, ...live.frame}),
    ...(first.tickCount === live.tickCount ? [] : [`ticks: ${first.tickCount} → ${live.tickCount}`]),
    ...(first.anchors.length === live.anchors.length ? [] : ['anchors: count changed']),
    ...first.anchors.flatMap((anchor, index) => compareAnchor(anchor, live.anchors[index], index))
  ];
}

/**
 * `geometry` as it reads once its drawing moves from box `from` to box `to`, scaled evenly, in a surface
 * of size `frame`. A picture with a fixed aspect ratio scales this way at every width.
 */
export function scaleDrawnGeometry(
  geometry: DrawnGeometry,
  from: DrawingBox,
  to: DrawingBox,
  frame: DrawnGeometry['frame']
): DrawnGeometry {
  const scale = to.width / from.width;
  const place = (box: DrawingBox): DrawingBox => ({
    x: to.x + (box.x - from.x) * scale,
    y: to.y + (box.y - from.y) * scale,
    width: box.width * scale,
    height: box.height * scale
  });
  return {
    frame,
    tickCount: geometry.tickCount,
    anchors: geometry.anchors.map(anchor => ({
      ...anchor,
      box: place(anchor.box),
      fontSize: anchor.fontSize === undefined ? undefined : anchor.fontSize * scale
    }))
  };
}

/**
 * Admits only immutable SVG layouts. Every appearance needs a complete first, live and font-settled
 * proof, and every recorded width needs either such a proof or a geometry check. A responsive layout
 * remains ineligible even when a finite set of samples happens to agree.
 */
export function computeDrawingEligibility(
  layout: DrawingLayout,
  proofs: readonly DrawingProof[],
  checks: readonly DrawingWidthCheck[] = []
): RecordedNativeDrawing['eligibility'] {
  if (layout !== 'intrinsic-svg') {
    return {isEligible: false, reason: layout};
  }
  const widths = [...new Set([...proofs, ...checks].map(proof => proof.width))].toSorted(
    (left, right) => left - right
  );
  const hasEveryWidth = RECORDED_DRAWING_WIDTHS.every(width => widths.includes(width));
  const hasEveryAppearance = RECORDED_DRAWING_APPEARANCES.every(appearance =>
    proofs.some(proof => proof.appearance === appearance)
  );
  const hasAgreement = proofs.every(
    proof =>
      proof.first.frame.width === proof.width &&
      proof.live.frame.width === proof.width &&
      proof.settled.frame.width === proof.width &&
      proof.first.ink !== undefined &&
      proof.live.ink !== undefined &&
      proof.settled.ink !== undefined &&
      compareDrawnContent(proof.first, proof.live).length === 0 &&
      compareDrawnContent(proof.first, proof.settled).length === 0
  );
  const hasGeometryAgreement = checks.every(
    check =>
      check.expected.frame.width === check.width &&
      check.live.frame.width === check.width &&
      compareDrawnGeometry(check.expected, check.live).length === 0
  );
  if (!hasEveryWidth || !hasEveryAppearance || !hasAgreement || !hasGeometryAgreement) {
    return {isEligible: false, reason: 'drawing-mismatch'};
  }
  return {isEligible: true, verifier: 'drawn-content-v1', widths};
}

/**
 * Measures the completed surface, including canvas and HTML ink. Semantic anchors supplement the
 * raster bounds so a legend or axis moving inside an unchanged outer box cannot pass.
 * @sideEffect Captures pixels and reads SVG image geometry in temporary script-free frames.
 */
export async function readDrawnContent(page: Page | Frame): Promise<DrawnContent> {
  await waitForDrawingResources(page);
  // First-paint evidence must not wait for layout to become stable.
  const owner = 'parentFrame' in page ? page.page() : page;
  const box = await page.locator('body').boundingBox();
  if (box === null) {
    throw new Error('The drawn-content guard could not measure its surface.');
  }
  const scroll = await owner.evaluate(() => ({x: window.scrollX, y: window.scrollY}));
  const png = await owner.screenshot({
    type: 'png',
    animations: 'disabled',
    // Firefox's driver cannot override the background. Ink is measured against the captured corner.
    omitBackground: owner.context().browser()?.browserType().name() !== 'firefox',
    scale: 'css',
    fullPage: true,
    clip: {...box, x: box.x + scroll.x, y: box.y + scroll.y}
  });
  const geometry = await readSurfaceGeometry(page);
  const ink = await page.evaluate(readDrawingInk, png.toString('base64'));
  return {...geometry, ink};
}

/**
 * The surface's frame, anchors, type and ticks, without the screenshot its ink needs.
 * @sideEffect Reads SVG image geometry in temporary script-free frames.
 */
export async function readDrawnGeometry(page: Page | Frame): Promise<DrawnGeometry> {
  await waitForDrawingResources(page);
  return readSurfaceGeometry(page);
}

/** @sideEffect Waits for the surface's fonts and images. */
async function waitForDrawingResources(page: Page | Frame): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, image => image.decode()));
  });
}

/** @sideEffect Reads SVG image geometry in temporary script-free frames. */
async function readSurfaceGeometry(page: Page | Frame): Promise<DrawnGeometry> {
  const scene = await page.evaluate(readDrawingScene);
  const text = await page.evaluate(readHtmlTextAnchors);
  const images = await readSvgImageScenes(page);
  return {
    frame: await readSurfaceFrame(page, scene.frame),
    anchors: [...scene.anchors, ...text, ...images.flatMap(image => image.anchors)],
    tickCount: scene.tickCount + images.reduce((count, image) => count + image.tickCount, 0)
  };
}

/** @sideEffect Reads the physical slot, whose iframe viewport can round fractional CSS widths. */
async function readSurfaceFrame(
  page: Page | Frame,
  content: DrawnContent['frame']
): Promise<DrawnContent['frame']> {
  if (!('parentFrame' in page) || page.parentFrame() === null) {
    return content;
  }
  const element = await page.frameElement();
  try {
    const box = await element.boundingBox();
    if (box === null) {
      throw new Error('The drawn-content guard could not measure its frame slot.');
    }
    return {width: box.width, height: box.height};
  } finally {
    await element.dispose();
  }
}

/** @sideEffect Reads visible HTML and math text without changing its layout. */
function readHtmlTextAnchors(): readonly DrawingAnchor[] {
  const body = document.body.getBoundingClientRect();
  const elements = [document.body, ...document.body.querySelectorAll('*')];
  return elements.flatMap(element => {
    if (element.closest('svg,script,style,template') !== null) {
      return [];
    }
    const style = getComputedStyle(element);
    const nodes = Array.from(element.childNodes).filter(
      node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== ''
    );
    return nodes.flatMap((node): readonly DrawingAnchor[] => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width + box.height === 0 || style.visibility === 'hidden') {
        return [];
      }
      return [
        {
          kind: 'text',
          name: node.textContent?.trim() ?? '',
          box: {x: box.x - body.x, y: box.y - body.y, width: box.width, height: box.height},
          fontSize: Number.parseFloat(style.fontSize)
        }
      ];
    });
  });
}

/** @sideEffect Reads image sources and measures their isolated SVG documents. */
async function readSvgImageScenes(page: Page | Frame): Promise<readonly Omit<DrawnContent, 'ink'>[]> {
  const images = await page.evaluate(() => {
    const body = document.body.getBoundingClientRect();
    return Array.from(document.images, image => {
      const box = image.getBoundingClientRect();
      return {
        source: image.currentSrc,
        intrinsicWidth: image.naturalWidth,
        intrinsicHeight: image.naturalHeight,
        box: {x: box.x - body.x, y: box.y - body.y, width: box.width, height: box.height},
        fit: getComputedStyle(image).objectFit
      };
    });
  });
  const scenes = await Promise.all(
    images.map(async image => {
      const markup = await readSvgImageMarkup(page, image.source);
      return markup === undefined ? undefined : readSvgImageScene(page, image, markup);
    })
  );
  return scenes.filter(scene => scene !== undefined);
}

/** @sideEffect Reads only the image already present on the measured surface. */
async function readSvgImageMarkup(page: Page | Frame, source: string): Promise<string | undefined> {
  if (source.startsWith('data:')) {
    const separator = source.indexOf(',');
    const header = source.slice(0, separator);
    if (!header.startsWith('data:image/svg+xml')) {
      return undefined;
    }
    const encoded = source.slice(separator + 1);
    return header.includes(';base64')
      ? Buffer.from(encoded, 'base64').toString('utf8')
      : decodeURIComponent(encoded);
  }
  return page.evaluate(async source => {
    const response = await fetch(source, {credentials: 'same-origin'});
    if (!response.ok) {
      throw new Error(`The drawn-content guard could not read image ${response.status}.`);
    }
    return response.headers.get('content-type')?.includes('image/svg+xml') === true
      ? response.text()
      : undefined;
  }, source);
}

/** @sideEffect Creates and removes a sandboxed document so author SVG never enters the measured DOM. */
async function readSvgImageScene(
  page: Page | Frame,
  image: SvgImage,
  markup: string
): Promise<Omit<DrawnContent, 'ink'>> {
  const widthScale = image.box.width / image.intrinsicWidth;
  const heightScale = image.box.height / image.intrinsicHeight;
  const scale = image.fit === 'cover' ? Math.max(widthScale, heightScale) : Math.min(widthScale, heightScale);
  const width = image.intrinsicWidth * scale;
  const height = image.intrinsicHeight * scale;
  const token = crypto.randomUUID();
  await page.evaluate(
    ({token, markup, width, height}) => {
      const frame = document.createElement('iframe');
      frame.dataset.drawingGuard = token;
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;height:${height}px;border:0;opacity:0;pointer-events:none`;
      frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:;img-src data:"><style>:root{color-scheme:light dark}body{margin:0;width:${width}px;height:${height}px}svg{display:block;max-width:100%;height:auto}</style>${markup}`;
      document.body.append(frame);
    },
    {token, markup, width, height}
  );
  const element = page.locator(`[data-drawing-guard="${token}"]`);
  try {
    const frame = await (await element.elementHandle())?.contentFrame();
    if (frame === null || frame === undefined) {
      throw new Error('The drawn-content guard could not open its SVG image document.');
    }
    await frame.locator('body > svg').waitFor();
    await frame.evaluate(() => document.fonts.ready.then(() => undefined));
    const scene = await frame.evaluate(readDrawingScene);
    const x = image.box.x + (image.box.width - width) / 2;
    const y = image.box.y + (image.box.height - height) / 2;
    return {
      ...scene,
      anchors: scene.anchors.map(anchor => ({
        ...anchor,
        box: {...anchor.box, x: x + anchor.box.x, y: y + anchor.box.y}
      }))
    };
  } finally {
    await element.evaluate(element => element.remove());
  }
}

/** @sideEffect Reads the document's SVG geometry. */
function readDrawingScene(): Omit<DrawnContent, 'ink'> {
  const bounds = document.body.getBoundingClientRect();
  const placeBox = (box: DOMRect): DrawingBox => ({
    x: box.x - bounds.x,
    y: box.y - bounds.y,
    width: box.width,
    height: box.height
  });
  const checkHasVisibleBox = (style: CSSStyleDeclaration, box: DOMRect): boolean =>
    style.display !== 'none' && style.visibility !== 'hidden' && box.width + box.height > 0;
  const readText = (element: SVGGraphicsElement, style: CSSStyleDeclaration): DrawingAnchor => {
    const matrix = element.getScreenCTM();
    const scale = matrix === null ? 1 : Math.hypot(matrix.c, matrix.d);
    return {
      kind: 'text',
      name: element.textContent.trim(),
      box: placeBox(element.getBoundingClientRect()),
      fontSize: Number.parseFloat(style.fontSize) * scale
    };
  };
  const selector = [
    'svg text',
    'svg .role-frame > path.background',
    'svg .role-scope > path.background',
    'svg .role-legend',
    'svg .legend',
    'svg .plot',
    '[data-drawing-anchor]'
  ].join(',');
  const anchors = Array.from(document.querySelectorAll(selector)).flatMap(
    (element): readonly DrawingAnchor[] => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (!checkHasVisibleBox(style, box)) {
        return [];
      }
      if (element.localName === 'text' && element instanceof SVGGraphicsElement) {
        return [readText(element, style)];
      }
      const isLegend = element.matches('.role-legend,.legend,[data-drawing-anchor="legend"]');
      return [
        {
          kind: isLegend ? 'legend' : 'plot',
          name: element.getAttribute('aria-label') ?? element.getAttribute('class') ?? 'plot',
          box: placeBox(box)
        }
      ];
    }
  );
  const tickLabels = document.querySelectorAll(
    [
      '.role-axis-label text',
      '.xtick text',
      '.ytick text',
      '[aria-label$="-axis tick label"] text',
      '[aria-label$="-axis tick"] text',
      'g.tick text'
    ].join(',')
  );
  let tickCount = 0;
  for (const tick of tickLabels) {
    if (checkHasVisibleBox(getComputedStyle(tick), tick.getBoundingClientRect())) {
      tickCount += 1;
    }
  }
  return {frame: {width: bounds.width, height: bounds.height}, anchors, tickCount};
}

/** @sideEffect Decodes captured pixels in the document's realm. */
async function readDrawingInk(encoded: string): Promise<DrawingBox | undefined> {
  const image = new Image();
  image.src = `data:image/png;base64,${encoded}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (context === null) {
    throw new Error('The drawn-content guard needs a 2D canvas.');
  }
  context.drawImage(image, 0, 0);
  const {data, width, height} = context.getImageData(0, 0, canvas.width, canvas.height);
  const inkThreshold = 12;
  const background = {red: data[0]!, green: data[1]!, blue: data[2]!, alpha: data[3]!};
  const checkIsInk = (at: number): boolean => {
    const alpha = data[at + 3]!;
    const hasAlpha = Math.abs(alpha - background.alpha) > inkThreshold;
    const hasColor =
      alpha > inkThreshold &&
      Math.max(
        Math.abs(data[at]! - background.red),
        Math.abs(data[at + 1]! - background.green),
        Math.abs(data[at + 2]! - background.blue)
      ) > inkThreshold;
    return hasAlpha || hasColor;
  };
  // One tight pixel scan avoids allocating a pixel list for a large result.
  const edges = {left: width, top: height, right: -1, bottom: -1};
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (checkIsInk((y * width + x) * 4)) {
        edges.left = Math.min(edges.left, x);
        edges.top = Math.min(edges.top, y);
        edges.right = Math.max(edges.right, x);
        edges.bottom = Math.max(edges.bottom, y);
      }
    }
  }
  if (edges.right < 0) {
    return undefined;
  }
  // A fractional screenshot crop rounds outwards. It does not stretch the CSS-scaled pixels.
  return {
    x: edges.left,
    y: edges.top,
    width: edges.right - edges.left + 1,
    height: edges.bottom - edges.top + 1
  };
}

function compareInk(first: DrawingBox | undefined, live: DrawingBox | undefined): readonly string[] {
  if (first === undefined || live === undefined) {
    return first === live ? [] : ['ink: one drawing is empty'];
  }
  return [
    ...compareCoordinate('ink.left', first.x, live.x),
    ...compareCoordinate('ink.top', first.y, live.y),
    ...compareCoordinate('ink.right', first.x + first.width, live.x + live.width),
    ...compareCoordinate('ink.bottom', first.y + first.height, live.y + live.height)
  ];
}

function compareAnchor(
  first: DrawingAnchor,
  live: DrawingAnchor | undefined,
  index: number
): readonly string[] {
  const name = `anchor ${index} (${first.name})`;
  if (live === undefined || first.kind !== live.kind || first.name !== live.name) {
    return [`${name}: identity changed`];
  }
  const fonts = (): readonly string[] => {
    if (first.fontSize === undefined || live.fontSize === undefined) {
      return first.fontSize === live.fontSize ? [] : [`${name}: font missing`];
    }
    const hasFiniteFonts = Number.isFinite(first.fontSize) && Number.isFinite(live.fontSize);
    return !hasFiniteFonts || Math.abs(first.fontSize - live.fontSize) > FONT_TOLERANCE
      ? [`${name}: font size changed`]
      : [];
  };
  return [...compareBox(name, first.box, live.box), ...fonts()];
}

function compareBox(name: string, first: DrawingBox, live: DrawingBox): readonly string[] {
  const keys = ['x', 'y', 'width', 'height'] as const;
  return keys.flatMap(key => compareCoordinate(`${name}.${key}`, first[key], live[key]));
}

function compareCoordinate(name: string, first: number, live: number): readonly string[] {
  const hasFiniteValues = Number.isFinite(first) && Number.isFinite(live);
  return !hasFiniteValues || Math.abs(first - live) > PIXEL_TOLERANCE ? [`${name}: ${first} → ${live}`] : [];
}
