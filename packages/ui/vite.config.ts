import {readFileSync} from 'node:fs';
import {brotliDecompressSync} from 'node:zlib';

import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

/*
 * Constants.
 */

/** Suites that run on a touch screen, in a browser that has been one since it started. */
const TOUCH_SUITES = 'src/**/*.touch.test.{ts,tsx}';
/** The few suites WebKit also runs, each where WebKit can differ from Chromium. */
const WEBKIT_SUITES = [
  // Wordmark geometry must survive font reselection in both layout engines.
  'src/Wordmark.test.tsx',
  // How a button's row lays out its label once the label overflows is the engine's.
  'src/recipes/button.test.tsx',
  // Covering panels and responsive focus transitions depend on native layout and focus.
  'src/SidePanel.test.tsx',
  // Repainted controls must retain reader input through native hydration in every engine.
  'src/earlyInput.test.tsx',
  // Where focus lands when its control is removed is the engine's.
  'src/IconButtonStandIn.test.tsx',
  // Each engine exposes the meter role and its value text, and resolves the theme's colors, its own way.
  'src/Meter.test.tsx'
];

/** WOFF2's index of a table it names by number rather than tag. */
const WOFF2_CMAP_INDEX = 0;

/** WOFF2's flag value for a table named by a tag spelled out after the flags. */
const WOFF2_ARBITRARY_TAG = 63;

/** WOFF2's `glyf` and `loca` indexes, the tables whose transform version 0 means transformed. */
const WOFF2_GLYF_INDEXES = new Set([10, 11]);

const WOFF2_HEADER_BYTES = 48;

/*
 * Config.
 */

export default defineConfig({
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {include: ['react-dom/server', 'storybook/internal/csf', 'storybook/preview-api']},
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./browserSetup.ts'],
    // One file at a time: files share the browser's one pointer and keyboard, so a hover or drag in
    // one file lands in another's page when they run together, as a first run's order lets them.
    fileParallelism: false,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      commands: {readFontCharacters},
      instances: [
        {browser: 'chromium', exclude: [TOUCH_SUITES]},
        // Touch from the page's first load. On Linux, headless Chromium never gives a page a fine
        // pointer or hover again once it switches to touch, so a switch leaks into later files.
        {
          browser: 'chromium',
          name: 'chromium-touch',
          include: [TOUCH_SUITES],
          provider: playwright({contextOptions: {hasTouch: true}})
        },
        {browser: 'webkit', name: 'webkit', include: WEBKIT_SUITES},
        {
          browser: 'firefox',
          name: 'firefox',
          include: [
            'src/PendingControl.browser.test.tsx',
            'src/VersionSelect.test.tsx',
            'src/Popover.test.tsx',
            'src/Menu.test.tsx',
            'src/earlyInput.test.tsx',
            'src/IconButtonStandIn.test.tsx',
            'src/Meter.test.tsx'
          ]
        }
      ]
    }
  }
});

/*
 * Helpers.
 */

/**
 * The characters `fonts/<file>` maps to a glyph, as `unicode-range` text, read from its `cmap` table.
 * Only Node can read a WOFF2 file, since Chromium has no Brotli decompression.
 */
function readFontCharacters(_context: unknown, file: string): string {
  const woff2 = readFileSync(new URL(`./fonts/${file}`, import.meta.url));
  const {start, length, streamOffset} = findWoff2Cmap(woff2);
  const tables = brotliDecompressSync(woff2.subarray(streamOffset));
  return formatCodePoints(readCmap(tables.subarray(start, start + length)));
}

/**
 * Where the `cmap` table sits in a WOFF2 file's decompressed tables, which follow one another in
 * directory order, and where their compressed stream starts.
 */
function findWoff2Cmap(woff2: Buffer): {start: number; length: number; streamOffset: number} {
  const cursor = {offset: WOFF2_HEADER_BYTES};
  let tableStart = 0;
  let cmap: {start: number; length: number} | undefined;
  for (let table = 0; table < woff2.readUInt16BE(12); table += 1) {
    const {index, length} = readWoff2Entry(woff2, cursor);
    if (index === WOFF2_CMAP_INDEX) {
      cmap = {start: tableStart, length};
    }
    tableStart += length;
  }
  if (cmap === undefined) {
    throw new Error('The font has no cmap table to read its characters from.');
  }
  return {...cmap, streamOffset: cursor.offset};
}

/**
 * One WOFF2 table directory entry: its table's index and stored length.
 * @sideEffect Moves `cursor` past the entry.
 */
function readWoff2Entry(woff2: Buffer, cursor: {offset: number}): {index: number; length: number} {
  const flags = woff2.readUInt8(cursor.offset);
  cursor.offset += 1;
  const index = flags & 0x3f;
  if (index === WOFF2_ARBITRARY_TAG) {
    cursor.offset += 4;
  }
  const length = readBase128(woff2, cursor);
  const transformVersion = flags >> 6;
  const isTransformed = WOFF2_GLYF_INDEXES.has(index) ? transformVersion === 0 : transformVersion !== 0;
  return {index, length: isTransformed ? readBase128(woff2, cursor) : length};
}

/** @sideEffect Moves `cursor` past the number. */
function readBase128(woff2: Buffer, cursor: {offset: number}): number {
  let value = 0;
  let byte = 0x80;
  while ((byte & 0x80) !== 0) {
    byte = woff2.readUInt8(cursor.offset);
    cursor.offset += 1;
    value = value * 128 + (byte & 0x7f);
  }
  return value;
}

/** Every code point a `cmap` table maps to a glyph other than the missing glyph, in order. */
function readCmap(cmap: Buffer): readonly number[] {
  const recordCount = cmap.readUInt16BE(2);
  const subtables = Array.from({length: recordCount}, (_, record) => cmap.readUInt32BE(4 + record * 8 + 4));
  const formats = subtables.map(start => ({start, format: cmap.readUInt16BE(start)}));
  const full = formats.find(({format}) => format === 12);
  if (full !== undefined) {
    return readCmapFormat12(cmap, full.start);
  }
  const basic = formats.find(({format}) => format === 4);
  if (basic === undefined) {
    throw new Error('The font has no format 4 or 12 cmap subtable to read its characters from.');
  }
  return readCmapFormat4(cmap, basic.start);
}

function readCmapFormat12(cmap: Buffer, start: number): readonly number[] {
  const groupCount = cmap.readUInt32BE(start + 12);
  return Array.from({length: groupCount}, (_, group) => {
    const at = start + 16 + group * 12;
    const first = cmap.readUInt32BE(at);
    const firstGlyph = cmap.readUInt32BE(at + 8);
    return Array.from({length: cmap.readUInt32BE(at + 4) - first + 1}, (_, step) => ({
      codePoint: first + step,
      glyph: firstGlyph + step
    }));
  })
    .flat()
    .filter(({glyph}) => glyph !== 0)
    .map(({codePoint}) => codePoint);
}

function readCmapFormat4(cmap: Buffer, start: number): readonly number[] {
  const segmentCount = cmap.readUInt16BE(start + 6) / 2;
  return Array.from({length: segmentCount}, (_, segment) =>
    readCmapSegment(cmap, start + 14 + segment * 2, segmentCount * 2)
  ).flat();
}

/**
 * The code points one format 4 segment maps to a glyph. Its end, start, delta and range offset sit in
 * four arrays `stride` bytes apart, the start's after a two-byte pad.
 */
function readCmapSegment(cmap: Buffer, endAt: number, stride: number): number[] {
  const end = cmap.readUInt16BE(endAt);
  const first = cmap.readUInt16BE(endAt + stride + 2);
  const delta = cmap.readInt16BE(endAt + stride * 2 + 2);
  const rangeOffsetAt = endAt + stride * 3 + 2;
  const rangeOffset = cmap.readUInt16BE(rangeOffsetAt);
  // The table ends with a segment for 0xFFFF alone, which maps nothing.
  const codePoints = Array.from({length: Math.min(end, 0xfffe) - first + 1}, (_, step) => first + step);
  return codePoints.filter(codePoint => {
    if (rangeOffset === 0) {
      return ((codePoint + delta) & 0xffff) !== 0;
    }
    const listed = cmap.readUInt16BE(rangeOffsetAt + rangeOffset + (codePoint - first) * 2);
    return listed !== 0 && ((listed + delta) & 0xffff) !== 0;
  });
}

/** Sorted code points as `unicode-range` text, each run of neighbors as one range. */
function formatCodePoints(codePoints: readonly number[]): string {
  const hex = (codePoint: number) => codePoint.toString(16).toUpperCase().padStart(4, '0');
  const runs: [number, number][] = [];
  for (const codePoint of codePoints) {
    const last = runs.at(-1);
    if (last !== undefined && last[1] === codePoint - 1) {
      last[1] = codePoint;
    } else {
      runs.push([codePoint, codePoint]);
    }
  }
  return runs
    .map(([first, last]) => (first === last ? `U+${hex(first)}` : `U+${hex(first)}-${hex(last)}`))
    .join(', ');
}
