/*
 * Types.
 */

export type RawImage = {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
};

export type Rgb = {readonly red: number; readonly green: number; readonly blue: number};

export type Box = {readonly x: number; readonly y: number; readonly width: number; readonly height: number};

export type CardFrame = {readonly scale: number; readonly crop: Box};

export type FrameAnchor = 'whole' | 'top' | 'painted';

type Run = {readonly start: number; readonly end: number; readonly ink: number};

type KeptSpan = {
  readonly start: number;
  readonly end: number;
  readonly reachStart: number;
  readonly reachEnd: number;
};

/*
 * Constants.
 */

const PIXEL_CHANNELS = 4;
const ALPHA_CHANNEL = 3;

/** A pixel may differ this far from the surface and still count as empty. */
export const INK_THRESHOLD = 12;

/** A painted background covers its box, unlike a chart's marks on the page surface. */
const FULL_BLEED_SHARE = 0.95;

/**
 * Filling may lose at most a fifth of a picture: a wide scene loses sky and floor (16% at 1.6:1),
 * while squarer drawings would lose their subject.
 */
const MAX_FILL_CROP = 0.2;

/** This many empty captured rows or columns separates two runs of ink. */
const RUN_GAP = 16;

/** A single empty band separates a recorded frame's stroke from the painted picture inside it. */
const PAINTED_RUN_GAP = 1;

/** Edge-cut runs below this share of the ink are clipped fragments rather than the drawing. */
const CUT_SHARE = 0.15;

/*
 * Helpers.
 */

/** Frames the drawing with margin, stopping short of clipped fragments at the image's edges. */
export function computeCardBox(image: RawImage, surface: Rgb, margin: number): Box {
  const padded = {x: 0, y: 0, width: image.width + 2 * margin, height: image.height + 2 * margin};
  const found = findInk(image, surface);
  if (found === undefined) {
    return padded;
  }
  const {ink, reach} = found;
  const bounds = {
    x: computeReachStart(reach.x, margin),
    y: computeReachStart(reach.y, margin),
    right: computeReachEnd(reach.x + reach.width, image.width, margin),
    bottom: computeReachEnd(reach.y + reach.height, image.height, margin)
  };
  return growWithin({...ink, x: ink.x + margin, y: ink.y + margin}, margin, {
    x: bounds.x,
    y: bounds.y,
    width: bounds.right - bounds.x,
    height: bounds.bottom - bounds.y
  });
}

/** Fits a drawing whole, or keeps a tall cell's full width and crops only its end. */
export function computeCardFrame(
  box: Box,
  room: {readonly width: number; readonly height: number},
  anchor: FrameAnchor
): CardFrame {
  if (anchor !== 'top') {
    return {scale: Math.min(room.width / box.width, room.height / box.height), crop: box};
  }
  const scale = room.width / box.width;
  return {scale, crop: {...box, height: Math.min(box.height, Math.round(room.height / scale))}};
}

/** Finds a picture's painted box, excluding drawings that leave its surface mostly empty. */
export function findFullBleedBox(image: RawImage, surface: Rgb): Box | undefined {
  const ink = findInk(image, surface)?.ink;
  if (ink === undefined) {
    return undefined;
  }
  const rows = countInk(image, ink, surface, 'rows');
  const inkCount = rows.reduce((total, count) => total + count, 0);
  if (inkCount < FULL_BLEED_SHARE * ink.width * ink.height) {
    return undefined;
  }
  const columns = findPaintedSpan(countInk(image, ink, surface, 'columns'), ink.height);
  const paintedRows = findPaintedSpan(rows, ink.width);
  if (columns === undefined || paintedRows === undefined) {
    return undefined;
  }
  return {
    x: columns.start,
    y: paintedRows.start,
    width: columns.end - columns.start + 1,
    height: paintedRows.end - paintedRows.start + 1
  };
}

/** Centers a fill crop, or leaves a picture fitted when filling would lose too much of it. */
export function computeFillFrame(
  box: Box,
  size: {readonly width: number; readonly height: number}
): CardFrame | undefined {
  const cardAspect = size.width / size.height;
  const aspect = box.width / box.height;
  if (Math.min(aspect / cardAspect, cardAspect / aspect) < 1 - MAX_FILL_CROP) {
    return undefined;
  }
  const width = aspect > cardAspect ? box.height * cardAspect : box.width;
  const height = width / cardAspect;
  return {
    scale: size.width / width,
    crop: {x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height}
  };
}

/** Drops sparse inset bands and isolated frame strokes, keeping surface-colored patches inside. */
function findPaintedSpan(counts: readonly number[], crossSize: number): Run | undefined {
  const dense = counts.map(count => (count >= FULL_BLEED_SHARE * crossSize ? count : 0));
  const runs = listRuns(dense, PAINTED_RUN_GAP);
  const total = runs.reduce((sum, run) => sum + run.ink, 0);
  const kept = runs.filter(run => run.ink >= total * CUT_SHARE);
  const first = kept[0];
  const last = kept.at(-1);
  return first === undefined || last === undefined ? undefined : {...first, end: last.end};
}

function findInk(image: RawImage, surface: Rgb): {ink: Box; reach: Box} | undefined {
  const whole = {x: 0, y: 0, width: image.width, height: image.height};
  const columns = computeKeptSpan(countInk(image, whole, surface, 'columns'));
  if (columns === undefined) {
    return undefined;
  }
  const kept = {...whole, x: columns.start, width: columns.end - columns.start + 1};
  const rows = computeKeptSpan(countInk(image, kept, surface, 'rows'));
  if (rows === undefined) {
    return undefined;
  }
  return {
    ink: {
      x: columns.start,
      y: rows.start,
      width: columns.end - columns.start + 1,
      height: rows.end - rows.start + 1
    },
    reach: {
      x: columns.reachStart,
      y: rows.reachStart,
      width: columns.reachEnd - columns.reachStart + 1,
      height: rows.reachEnd - rows.reachStart + 1
    }
  };
}

function computeReachStart(reachStart: number, margin: number): number {
  return reachStart === 0 ? 0 : reachStart + margin;
}

function computeReachEnd(reachEnd: number, size: number, margin: number): number {
  return reachEnd === size ? size + 2 * margin : reachEnd + margin;
}

function growWithin(box: Box, margin: number, bounds: Box): Box {
  const x = Math.max(bounds.x, box.x - margin);
  const y = Math.max(bounds.y, box.y - margin);
  const right = Math.min(bounds.x + bounds.width, box.x + box.width + margin);
  const bottom = Math.min(bounds.y + bounds.height, box.y + box.height + margin);
  return {x, y, width: right - x, height: bottom - y};
}

function checkIsInk(image: RawImage, x: number, y: number, surface: Rgb): boolean {
  const at = (y * image.width + x) * PIXEL_CHANNELS;
  const alpha = image.data[at + ALPHA_CHANNEL] ?? 0;
  if (alpha === 0) {
    return false;
  }
  const red = Math.abs((image.data[at] ?? 0) - surface.red);
  const green = Math.abs((image.data[at + 1] ?? 0) - surface.green);
  const blue = Math.abs((image.data[at + 2] ?? 0) - surface.blue);
  return Math.max(red, green, blue) > INK_THRESHOLD;
}

function countInk(image: RawImage, box: Box, surface: Rgb, lines: 'rows' | 'columns'): number[] {
  const counts = Array.from({length: lines === 'rows' ? image.height : image.width}, () => 0);
  for (let y = box.y; y < box.y + box.height; y += 1) {
    for (let x = box.x; x < box.x + box.width; x += 1) {
      if (checkIsInk(image, x, y, surface)) {
        const line = lines === 'rows' ? y : x;
        counts[line] = (counts[line] ?? 0) + 1;
      }
    }
  }
  return counts;
}

/** Keeps whole labels and legends, excluding only small edge-cut runs separated by empty space. */
function computeKeptSpan(counts: readonly number[]): KeptSpan | undefined {
  const runs = listRuns(counts);
  const total = runs.reduce((sum, run) => sum + run.ink, 0);
  const computeIsKept = (run: Run): boolean => {
    const isCut = run.start === 0 || run.end === counts.length - 1;
    return !isCut || run.ink >= total * CUT_SHARE;
  };
  // The last run stands when every run is stray, so a drawing made only of edge runs still shows.
  const kept = runs.findIndex(computeIsKept);
  const first = kept === -1 ? runs.length - 1 : kept;
  const last = Math.max(runs.findLastIndex(computeIsKept), first);
  const opening = runs[first];
  const closing = runs[last];
  if (opening === undefined || closing === undefined) {
    return undefined;
  }
  return {
    start: opening.start,
    end: closing.end,
    reachStart: (runs[first - 1]?.end ?? -1) + 1,
    reachEnd: (runs[last + 1]?.start ?? counts.length) - 1
  };
}

function listRuns(counts: readonly number[], gap = RUN_GAP): readonly Run[] {
  const runs: Run[] = [];
  let current: {start: number; end: number; ink: number} | undefined;
  let empty = 0;
  for (let index = 0; index < counts.length; index += 1) {
    const count = counts[index] ?? 0;
    if (count === 0) {
      empty += 1;
      if (current !== undefined && empty >= gap) {
        runs.push(current);
        current = undefined;
      }
      continue;
    }
    empty = 0;
    if (current === undefined) {
      current = {start: index, end: index, ink: count};
    } else {
      current.end = index;
      current.ink += count;
    }
  }
  if (current !== undefined) {
    runs.push(current);
  }
  return runs;
}
