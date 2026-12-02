import '#/index.css';
import {expect, test} from 'vitest';
import {commands} from 'vitest/browser';

import {FONT_FACES, FONT_STACKS, listWebFaces, parseRanges} from '#/theme/fontFaces.ts';

/*
 * Types.
 */

declare module 'vitest/browser' {
  interface BrowserCommands {
    readFontCharacters: (file: string) => Promise<string>;
  }
}

/*
 * Constants.
 */

/** Mixed case, digits and punctuation, so the width compared is a line's, not one letter's. */
const SAMPLE = 'The quick brown fox jumps over 12 lazy dogs, then runs 3.5 km home.';

const SAMPLE_SIZE_PX = 32;

const CODE_SAMPLE =
  'const total = prices.reduce((sum, price) => sum + price, 0);\n\treturn {customer_id: 123, total, currency: "USD"};';

const CODE_SIZES_PX = [13.6, 16, 27.2];
const CODE_WIDTHS_PX = [240, 358, 640];
const CODE_WIDTH_TOLERANCE_PX = 0.5;

/**
 * Matching average letter widths leaves a real line a little off. Past this, a late font visibly moves
 * the line's end.
 */
const WIDTH_TOLERANCE = 0.04;

/** A line box rounds its ascent and descent apart, so the two can land a pixel apart. */
const HEIGHT_TOLERANCE_PX = 1;

const FALLBACK_FAMILY = /^(.+) Fallback (.+)$/;

/** Linux's usual Arial, with Arial's letter widths, so a face sized from Arial fits it too. */
const LINUX_ARIAL = /local\('Liberation Sans( Bold)?'\)/;

/** Basic Latin's and Latin-1's printable characters, less the invisible soft hyphen. */
const LATIN_CHARACTERS = [...range(0x21, 0x7e), ...range(0xa1, 0xff)]
  .filter(codePoint => codePoint !== 0xad)
  .map(codePoint => String.fromCodePoint(codePoint));

/**
 * Punctuation, currency, arrows, maths, scripts, fractions and Greek an author may put in a heading.
 * Each is one UTF-16 unit, so splitting keeps every character whole.
 */
const SYMBOL_CHARACTERS = '‘’‚“”„–—…•†‡′″‹›⁄‰€™←↑→↓↔−±×÷≤≥≠≈√∞∑∂∫∆⁰⁴⁵⁶⁷⁸⁹₀₁₂₃⅛αβγδπσΔΩ'.split('');

/** Michroma glyphs that read as other text, such as `%` as "o/o". */
const MISREAD_CHARACTERS = ['%', '°', '¢', '€', '¼', '½', '¾'];

const DISPLAY_FILE = 'michroma-latin-400.woff2';

/*
 * Tests.
 */

for (const [fallbackFamily, rules] of Object.entries(FONT_FACES)) {
  const [, webFamily, systemName] = FALLBACK_FAMILY.exec(fallbackFamily) ?? [];
  if (webFamily === undefined) {
    continue;
  }
  for (const {fontWeight} of Array.isArray(rules) ? rules : [rules]) {
    const weight = String(fontWeight);
    test(`${webFamily} ${weight} and its ${systemName} fallback set a line in the same box`, async ({
      skip
    }) => {
      const font = `${weight} ${SAMPLE_SIZE_PX}px`;
      const isInstalled = await document.fonts.load(`${font} '${fallbackFamily}'`).then(
        faces => faces.length > 0,
        () => false
      );
      if (!isInstalled) {
        skip(`${systemName} isn't installed here.`);
      }
      await document.fonts.load(`${font} '${webFamily}'`);

      const webBox = measureSample(webFamily, font);
      const fallbackBox = measureSample(fallbackFamily, font);

      expect(Math.abs(fallbackBox.height - webBox.height)).toBeLessThanOrEqual(HEIGHT_TOLERANCE_PX);
      expect(Math.abs(fallbackBox.width / webBox.width - 1)).toBeLessThan(WIDTH_TOLERANCE);
    });
    if (webFamily === 'Ioskeley Mono NL') {
      test(`${weight} code keeps its lines and wrapping in the ${systemName} fallback`, async ({skip}) => {
        const faces = await document.fonts.load(`${weight} 16px '${fallbackFamily}'`).catch(() => []);
        if (faces.length === 0) {
          skip(`${systemName} isn't installed here.`);
        }
        await document.fonts.load(`${weight} 16px '${webFamily}'`);
        for (const size of CODE_SIZES_PX) {
          for (const width of CODE_WIDTHS_PX) {
            const web = measureCode(webFamily, weight, size, width);
            const fallback = measureCode(fallbackFamily, weight, size, width);
            expect(fallback.height).toBe(web.height);
            expect(fallback.lines).toHaveLength(web.lines.length);
            for (const [index, line] of fallback.lines.entries()) {
              expect(line.top).toBe(web.lines[index]!.top);
              expect(Math.abs(line.width - web.lines[index]!.width)).toBeLessThanOrEqual(
                CODE_WIDTH_TOLERANCE_PX
              );
            }
          }
        }
      });
    }
  }
}

test('every fallback sized from Arial also names Linux’s Arial, so a Linux page keeps its lines', () => {
  const arialFaces = Object.entries(FONT_FACES)
    .filter(([family]) => FALLBACK_FAMILY.exec(family)?.[2] === 'Arial')
    .flatMap(([, rules]) => (Array.isArray(rules) ? rules : [rules]));

  expect(arialFaces).not.toHaveLength(0);
  for (const face of arialFaces) {
    expect(String(face.src)).toMatch(LINUX_ARIAL);
  }
});

test('each font file draws exactly the characters its family declares', async () => {
  for (const {file, characters} of listWebFaces()) {
    expect(await commands.readFontCharacters(file), file).toBe(characters);
  }
});

test('a heading draws each character in Michroma, or as body text where Michroma lacks it or misdraws it', async () => {
  const michromaCharacters = parseRanges(await commands.readFontCharacters(DISPLAY_FILE));
  const michroma = new FontFace(
    'Michroma own file',
    `url(${new URL(`../../fonts/${DISPLAY_FILE}`, import.meta.url).href})`
  );
  document.fonts.add(await michroma.load());
  const characters = [...LATIN_CHARACTERS, ...SYMBOL_CHARACTERS];
  // A system face the device lacks fails its load, and the rest still load.
  await Promise.allSettled(
    [FONT_STACKS.display, FONT_STACKS.body].map(stack =>
      document.fonts.load(`${SAMPLE_SIZE_PX}px ${stack}`, characters.join(''))
    )
  );
  await document.fonts.ready;

  const misdrawn = characters.filter(character => {
    const codePoint = character.codePointAt(0) ?? 0;
    const isMichromaGlyph =
      !MISREAD_CHARACTERS.includes(character) &&
      michromaCharacters.some(([first, last]) => codePoint >= first && codePoint <= last);
    const expected = isMichromaGlyph ? "'Michroma own file'" : FONT_STACKS.body;
    const font = `400 ${SAMPLE_SIZE_PX}px`;
    return (
      measureText(character, `${font} ${FONT_STACKS.display}`).width !==
      measureText(character, `${font} ${expected}`).width
    );
  });
  document.fonts.delete(michroma);

  expect(misdrawn).toEqual([]);
});

/*
 * Helpers.
 */

/** @sideEffect Adds and removes wrapping code to measure its actual line fragments. */
function measureCode(family: string, weight: string, size: number, width: number) {
  const code = document.createElement('pre');
  code.textContent = CODE_SAMPLE;
  Object.assign(code.style, {
    font: `${weight} ${size}px '${family}'`,
    lineHeight: '1.5',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    tabSize: '2',
    width: `${width}px`,
    margin: '0'
  });
  document.body.append(code);
  const box = code.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(code);
  const lines = [...range.getClientRects()].map(line => ({top: line.top - box.top, width: line.width}));
  code.remove();
  return {height: box.height, lines};
}
/**
 * The box `SAMPLE` takes on one line in `family`, at the line height the font itself asks for.
 * @sideEffect Adds a line to the page and removes it.
 */
function measureSample(family: string, font: string): DOMRect {
  return measureText(SAMPLE, `${font} '${family}'`);
}

/**
 * The box `text` takes on one line in the CSS `font` shorthand, at the line height the fonts ask for.
 * @sideEffect Adds a line to the page and removes it.
 */
function measureText(text: string, font: string): DOMRect {
  const line = document.createElement('span');
  line.textContent = text;
  Object.assign(line.style, {display: 'inline-block', whiteSpace: 'nowrap', font});
  document.body.append(line);
  const box = line.getBoundingClientRect();
  line.remove();
  return box;
}

function range(first: number, last: number): number[] {
  return Array.from({length: last - first + 1}, (_, step) => first + step);
}
