import {chromium} from 'playwright-core';
import type {Page} from 'playwright-core';
import {expect, onTestFinished, test} from 'vite-plus/test';

import {shootPageCard} from '#/record/pageCard.ts';
import type {Rgb} from '#/record/previewFraming.ts';

/*
 * Types.
 */

type Paint = 'red' | 'blue' | 'green' | 'orange' | 'purple' | 'teal' | 'pink';

/*
 * Constants.
 */

/** Each part of a fixture paints its own color, so a card's pixels say which part was shot. */
const PAINTS: Readonly<Record<Paint, Rgb>> = {
  red: {red: 220, green: 20, blue: 20},
  blue: {red: 20, green: 40, blue: 220},
  green: {red: 20, green: 180, blue: 60},
  orange: {red: 240, green: 150, blue: 20},
  purple: {red: 140, green: 30, blue: 180},
  teal: {red: 20, green: 160, blue: 170},
  pink: {red: 240, green: 120, blue: 200}
};

/** Far more pixels than a scaled edge's blend, so a color counts only where a part was drawn. */
const SHOWN_PIXELS = 500;

/** How far a pixel may drift from its paint, as encoding and scaling move it. */
const PAINT_TOLERANCE = 10;

/** A filled card is the picture to its corners, less only the blend at its scaled edges. */
const FILLED_SHARE = 0.99;

/** A fitted 1.6:1 or squarer figure leaves surface beside it, so it covers well under this share. */
const FITTED_SHARE = 0.9;

const CARD_SIZE = {width: 1200, height: 630};
const CARD_PIXELS = CARD_SIZE.width * CARD_SIZE.height;
const FITTED_PADDING = 16;

const WHITE_PIXEL = [255, 255, 255];

const TWO_FIGURES = [
  cellItem('first', frame('View of cell first', 'red')),
  cellItem('second', frame('Figure of cell second', 'blue'))
].join('');

/*
 * Tests.
 */

test.each(['chart', 'table', 'text'] as const)(
  'a %s opening fills the card without clipping, on the page surface in both themes',
  async kind => {
    const figure =
      kind === 'chart'
        ? frame('Figure of cell opening', 'blue').replace('300px', '120px').replace('150px', '80px')
        : '<div role="group" aria-label="Table of cell opening"><table style="border-spacing:0"><tbody><tr><td style="width:120px;height:80px;padding:0;background:rgb(20,180,60)"></td></tr></tbody></table></div>';
    const page = await openPage(kind === 'text' ? '' : cellItem('opening', figure));
    await page.locator('header').evaluate(element => {
      element.style.width = '180px';
      element.style.height = '80px';
      const heading = document.createElement('h1');
      heading.textContent = 'Opening words';
      heading.style.cssText = 'margin:0;font-size:20px';
      element.replaceChildren(heading);
    });
    const paint = {chart: 'blue', table: 'green', text: 'pink'} as const;
    for (const surface of ['rgb(248, 250, 252)', 'rgb(11, 14, 20)']) {
      await page.evaluate(surface => {
        document.documentElement.style.background = surface;
        document.body.style.background = 'transparent';
        for (const element of document.querySelectorAll<HTMLElement>('[data-reader-section]')) {
          element.style.background = 'white';
        }
      }, surface);
      const card = (await shootPageCard(page))!;
      const pixels = await page.evaluate(async png => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        context.drawImage(image, 0, 0);
        return {
          size: [image.width, image.height],
          corners: [
            [0, 0],
            [1199, 0],
            [0, 629],
            [1199, 629]
          ].map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data].slice(0, 3))
        };
      }, card.png);
      expect(pixels.size).toEqual([1200, 630]);
      const expected = surface.match(/\d+/g)!.map(Number);
      expect(pixels.corners).toEqual([expected, expected, expected, expected]);
      const counts = await page.evaluate(countPaints, {
        png: card.png,
        paints: PAINTS,
        tolerance: PAINT_TOLERANCE
      });
      expect(counts[paint[kind]]).toBeGreaterThan(1200 * 630 * 0.25);
      expect(counts[paint[kind]]).toBeLessThan(1152 * 582);
    }
  }
);

test('an unfinished figure fails its cover capture instead of storing an in-flight drawing', async () => {
  const page = await openPage(
    cellItem('pending', `<figure data-pending="true">${frame('Figure of cell pending', 'blue')}</figure>`)
  );
  await expect(shootPageCard(page)).rejects.toMatchObject({name: 'TimeoutError'});
});

test('a recorded view image supplies the card while its live frame is dormant', async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect width="300" height="150" fill="${toCss('blue')}"/></svg>`;
  const page = await openPage(
    cellItem(
      'saved',
      `<div><img alt="View of cell saved" width="300" height="150" src="data:image/svg+xml,${encodeURIComponent(svg)}">${frame('View of cell saved', 'red').replace('height:150px', 'height:0')}</div>`
    )
  );
  const shown = await readShownPaints(page, {});
  expect(shown).toContain('blue');
  expect(shown).not.toContain('red');
  expect(await readPaintShare(page, 'blue')).toBeGreaterThan(FILLED_SHARE);
});

test('a dormant recorded strip supplies only its visible capture, not the neighboring capture', async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="200"><rect width="320" height="200" fill="${toCss('green')}"/><rect x="320" width="320" height="200" fill="${toCss('blue')}"/></svg>`;
  const page = await openPage(
    cellItem(
      'saved',
      `<div><div style="position:relative;overflow:hidden;width:320px;height:200px">
        <img data-capture-strip="saved:view" alt="View of cell saved" style="position:absolute;left:-320px;width:640px;height:200px" src="data:image/svg+xml,${encodeURIComponent(svg)}">
      </div>${frame('View of cell saved', 'red').replace('height:150px', 'height:0')}</div>`
    )
  );
  expect(await readShownPaints(page, {})).toEqual(['blue']);
  expect(await readPaintShare(page, 'blue')).toBeGreaterThan(FILLED_SHARE);
});

test('a strip waiting for a matching capture gives way to the live figure', async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${toCss('green')}"/></svg>`;
  const page = await openPage(
    cellItem(
      'saved',
      `<div><div style="width:320px;height:200px;background:${toCss('green')}">
        <img data-capture-strip="saved:figure" alt="" style="visibility:hidden" src="data:image/svg+xml,${encodeURIComponent(svg)}">
      </div>${sizedFrame('Figure of cell saved', 'blue', 320, 200)}</div>`
    )
  );
  expect(await readShownPaints(page, {})).toEqual(['blue']);
});

test('a saved view can hand over to its live frame while the card is prepared', async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${toCss('green')}"/></svg>`;
  const page = await openPage(
    cellItem(
      'saved',
      `<div style="display:grid;width:320px"><div data-saved-viewport="" style="grid-area:1/1;overflow:hidden;height:200px">
        <img data-capture-strip="saved:view" alt="View of cell saved" width="320" height="200" src="data:image/svg+xml,${encodeURIComponent(svg)}">
      </div>${sizedFrame('View of cell saved', 'blue', 320, 200).replace('height:200px', 'height:0;grid-area:1/1')}</div>`
    )
  );
  const handoff = page
    .context()
    .waitForEvent('page')
    .then(() =>
      page.evaluate(() => {
        document.querySelector('[data-saved-viewport]')!.remove();
        document.querySelector('iframe')!.style.height = '200px';
      })
    );
  const shown = await readShownPaints(page, {});
  await handoff;
  expect(shown).toEqual(['blue']);
});

test('a preview cell that is not the first figure is the one shot', async () => {
  const page = await openPage(TWO_FIGURES);

  const shown = await readShownPaints(page, {previewCell: 'second'});

  expect(shown).toContain('blue');
  expect(shown).not.toContain('red');
});

test('a preview cell the page does not show gives way to the first figure', async () => {
  const page = await openPage(TWO_FIGURES);

  const shown = await readShownPaints(page, {previewCell: 'missing'});

  expect(shown).toContain('red');
  expect(shown).not.toContain('blue');
});

test('a frame card keeps its content without the surrounding inset edge', async () => {
  const page = await openPage(
    cellItem(
      'gauge',
      `<figure data-output-card="" style="margin:0;width:300px;border-radius:10px;overflow:hidden;outline:8px solid ${toCss('green')};outline-offset:-8px">
        ${frame('View of cell gauge', 'blue')}
      </figure>`
    )
  );

  const shown = await readShownPaints(page, {previewCell: 'gauge'});

  expect(shown).toContain('blue');
  expect(shown).not.toContain('green');
  const outline = await page
    .locator('[data-output-card]')
    .evaluate(element => getComputedStyle(element).outlineStyle);
  expect(outline).toBe('solid');
});

test('a sticky app header cannot cover any part of an element-framed card', async () => {
  const page = await openPage(
    cellItem('orbit', frame('View of cell orbit', 'blue')) + '<div style="height:2000px"></div>'
  );
  await page.evaluate(paint => {
    const header = document.createElement('header');
    header.dataset.pageBar = 'true';
    header.style.cssText = `position:fixed;inset:0 0 auto;height:300px;background:${paint};z-index:10`;
    document.body.append(header);
  }, toCss('green'));
  const shown = await readShownPaints(page, {previewCell: 'orbit'});
  expect(shown).toContain('blue');
  expect(shown).not.toContain('green');
  expect(await page.locator('[data-page-bar]').evaluate(el => getComputedStyle(el).visibility)).toBe(
    'visible'
  );
});

test('paired captures keep the drawing fixed when the other theme reveals edge ink', async () => {
  const page = await openPage(
    cellItem(
      'orbit',
      `<iframe title="View of cell orbit" style="border:0;width:800px;height:400px;display:block"
        srcdoc="<body style='margin:0'><div style='margin:80px auto;width:400px;height:240px;background:${toCss('blue')}'></div></body>"></iframe>`
    )
  );
  const light = (await shootPageCard(page))!;
  const frame = await page
    .locator('iframe')
    .elementHandle()
    .then(element => element!.contentFrame());
  await frame!.evaluate(paint => {
    const edge = document.createElement('div');
    edge.style.cssText = `position:fixed;inset:0 0 auto;height:1px;background:${paint}`;
    document.body.append(edge);
  }, toCss('green'));
  const dark = (await shootPageCard(page, {framing: light.framing}))!;
  expect(dark.png).toBe(light.png);
});

test('a painted view that reaches its own edges fills the card, as a traced scene does', async () => {
  const page = await openPage(cellItem('scene', sizedFrame('View of cell scene', 'red', 320, 200)));

  expect(await readPaintShare(page, 'red')).toBeGreaterThan(FILLED_SHARE);
});

test('a chart keeps the surface round it, so its axes and labels stay whole', async () => {
  const page = await openPage(cellItem('chart', sizedFrame('Figure of cell chart', 'blue', 320, 200)));

  expect(await readPaintShare(page, 'blue')).toBeLessThan(FITTED_SHARE);
  expect((await shootPageCard(page))!.framing).toEqual({
    crop: {x: 0, y: 0, width: 320, height: 200},
    scale: (CARD_SIZE.height - 2 * FITTED_PADDING) / 200
  });
});

test.each([
  ['an orbit', 300, 240],
  ['spinning circles', 240, 270]
])(
  'a painted view shaped like %s stays fitted, since filling would crop too much of it',
  async (_, width, height) => {
    const page = await openPage(cellItem('shape', sizedFrame('View of cell shape', 'red', width, height)));

    expect(await readPaintShare(page, 'red')).toBeLessThan(FITTED_SHARE);
  }
);

test('a painted view drawn on the page surface stays fitted', async () => {
  const ring = `<div style='margin:20px;height:150px;border:4px solid ${toCss('red')}'></div>`;
  const page = await openPage(
    cellItem(
      'ring',
      `<iframe title="View of cell ring" style="border:0;width:320px;height:200px;display:block" srcdoc="<body style='margin:0'>${ring}</body>"></iframe>`
    )
  );
  const card = (await shootPageCard(page))!;

  const corners = await page.evaluate(readCorners, card.png);

  expect(corners).toEqual([WHITE_PIXEL, WHITE_PIXEL, WHITE_PIXEL, WHITE_PIXEL]);
  expect(card.framing.crop).toEqual({x: 20, y: 20, width: 280, height: 158});
});

test('a preview text cell is shot whole, formula and words together', async () => {
  const page = await openPage(
    [
      cellItem('chart', frame('View of cell chart', 'red')),
      cellItem(
        'intro',
        `<div data-text-prose="" style="${block('orange', 160)}"><div class="katex-display" style="${block('purple', 80)}"></div></div>`
      )
    ].join('')
  );

  const shown = await readShownPaints(page, {previewCell: 'intro'});

  expect(shown).toEqual(expect.arrayContaining(['orange', 'purple']));
  expect(shown).not.toContain('red');
});

test('a preview data cell is its table, without the search beside it', async () => {
  const page = await openPage(
    [
      cellItem('chart', frame('View of cell chart', 'red')),
      cellItem(
        'planets',
        `<div role="group" aria-label="Table of cell planets">
          <input aria-label="Search Table of cell planets" style="${block('blue', 60)}" />
          <table><tbody><tr><td style="${block('green', 120)}"></td></tr></tbody></table>
        </div>`
      )
    ].join('')
  );

  const shown = await readShownPaints(page, {previewCell: 'planets'});

  expect(shown).toContain('green');
  expect(shown).not.toContain('blue');
  expect(shown).not.toContain('red');
});

test('a preview SQL cell shows its highlighted query instead of its result or figure', async () => {
  const page = await openPage(
    cellItem(
      'query',
      `<pre aria-label="SQL source" data-highlight="done" style="${block('purple', 120)}">
          <code style="${block('teal', 80)}"></code>
        </pre>
        <div role="group" aria-label="Table of cell query">
          <table><tbody><tr><td style="${block('green', 120)}"></td></tr></tbody></table>
        </div>
        ${frame('Figure of cell query', 'blue')}`
    )
  );

  const shown = await readShownPaints(page, {previewCell: 'query'});

  expect(shown).toContain('teal');
  expect(shown).not.toContain('purple');
  expect(shown).not.toContain('green');
  expect(shown).not.toContain('blue');
});

test('with no figure, the first code cell that printed opens the card, ahead of an earlier text cell', async () => {
  const page = await openPage(
    [
      cellItem('intro', `<div data-text-prose="" style="${block('orange', 160)}"></div>`),
      cellItem('quiet', `<pre aria-label="TypeScript source" style="${block('purple', 80)}"></pre>`),
      cellItem(
        'count',
        `<pre aria-label="TypeScript source" style="${block('teal', 80)}"></pre>
        <ol aria-label="Console output"><li>3</li></ol>`
      )
    ].join('')
  );

  const shown = await readShownPaints(page, {});

  expect(shown).toContain('teal');
  expect(shown).not.toContain('orange');
  expect(shown).not.toContain('purple');
});

test('a card waits for the code in view to be colored before it is shot', async () => {
  const page = await openPage(
    cellItem(
      'count',
      `<pre aria-label="TypeScript source" data-highlight="pending" style="${block('purple', 80)}"></pre>
      <ol aria-label="Console output"><li>3</li></ol>
      <script>
        setTimeout(() => {
          const code = document.querySelector('pre');
          code.style.background = '${toCss('teal')}';
          code.dataset.highlight = 'done';
        }, 300);
      </script>`
    )
  );

  const shown = await readShownPaints(page, {});

  expect(shown).toContain('teal');
  expect(shown).not.toContain('purple');
});

test('code whose colors never come is shot as it stands', async () => {
  const page = await openPage(
    cellItem(
      'count',
      `<pre aria-label="TypeScript source" data-highlight="pending" style="${block('purple', 80)}"></pre>
      <ol aria-label="Console output"><li>3</li></ol>`
    )
  );

  const shown = await readShownPaints(page, {});

  expect(shown).toContain('purple');
});

test('a diagram rendered as an image opens the card without its surrounding prose', async () => {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect width="300" height="150" fill="${toCss('green')}"/></svg>`;
  const page = await openPage(
    cellItem(
      'diagram',
      `<div data-text-prose=""><p style="${block('orange', 160)}">A diagram follows.</p>
        <div class="diagram"><img alt="Diagram" src="data:image/svg+xml,${encodeURIComponent(drawing)}" /></div>
      </div>`
    )
  );

  const shown = await readShownPaints(page, {});

  expect(shown).toContain('green');
  expect(shown).not.toContain('orange');
  expect(shown).not.toContain('pink');
});

test('with no figure and no code that printed, the card is the title and summary', async () => {
  const page = await openPage(
    cellItem('intro', `<div data-text-prose="" style="${block('orange', 160)}"></div>`)
  );

  const shown = await readShownPaints(page, {});

  expect(shown).toContain('pink');
  expect(shown).not.toContain('orange');
});

/*
 * Helpers.
 */

/**
 * A reader page of `cells` under a title.
 * @sideEffect Launches a browser, closed when the test finishes.
 */
async function openPage(cells: string): Promise<Page> {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await (await browser.newContext({deviceScaleFactor: 2})).newPage();
  await page.setContent(
    `<body style="margin:0;background:white">
      <header style="${block('pink', 120)}"><h1>Planets</h1><p>A summary.</p></header>
      <article><ol aria-label="Notebook cells">${cells}</ol></article>
    </body>`
  );
  return page;
}

/** The paints `page`'s card shows. */
async function readShownPaints(page: Page, options: {readonly previewCell?: string}): Promise<Paint[]> {
  const card = await shootPageCard(page, options);
  if (card === undefined) {
    throw new Error('The page gave no card.');
  }
  const counts = await page.evaluate(countPaints, {
    png: card.png,
    paints: PAINTS,
    tolerance: PAINT_TOLERANCE
  });
  return Object.entries(counts)
    .filter(([, count]) => count >= SHOWN_PIXELS)
    .map(([paint]) => paint as Paint);
}

function cellItem(cellName: string, body: string): string {
  return `<li data-cell="${cellName}" data-reader-section="" aria-label="Cell ${cellName}">${body}</li>`;
}

function frame(title: string, paint: Paint): string {
  return `<iframe title="${title}" style="border:0;width:300px;height:150px;display:block" srcdoc="<body style='margin:0;background:${toCss(paint)}'></body>"></iframe>`;
}

function sizedFrame(title: string, paint: Paint, width: number, height: number): string {
  return frame(title, paint)
    .replace('width:300px', `width:${width}px`)
    .replace('height:150px', `height:${height}px`);
}

/** The share of `page`'s card that `paint` covers. */
async function readPaintShare(page: Page, paint: Paint): Promise<number> {
  const card = (await shootPageCard(page))!;
  const counts = await page.evaluate(countPaints, {
    png: card.png,
    paints: PAINTS,
    tolerance: PAINT_TOLERANCE
  });
  return (counts[paint] ?? 0) / CARD_PIXELS;
}

/** Runs in the page: the color of each of the card's corners. */
async function readCorners(png: string): Promise<number[][]> {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
  context.drawImage(image, 0, 0);
  return [
    [0, 0],
    [image.width - 1, 0],
    [0, image.height - 1],
    [image.width - 1, image.height - 1]
  ].map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data].slice(0, 3));
}

function block(paint: Paint, height: number): string {
  return `display:block;width:400px;height:${height}px;margin:0;border:0;padding:0;background:${toCss(paint)}`;
}

function toCss(paint: Paint): string {
  const {red, green, blue} = PAINTS[paint];
  return `rgb(${red}, ${green}, ${blue})`;
}

/** Runs in the page: how many of the card's pixels each paint covers. */
async function countPaints(options: {
  png: string;
  paints: Record<string, {red: number; green: number; blue: number}>;
  tolerance: number;
}): Promise<Record<string, number>> {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${options.png}`)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const {data} = context.getImageData(0, 0, bitmap.width, bitmap.height);
  const entries = Object.entries(options.paints);
  const counts = Object.fromEntries(entries.map(([name]) => [name, 0]));
  for (let index = 0; index < data.length; index += 4) {
    const match = entries.find(
      ([, paint]) =>
        Math.abs(data[index]! - paint.red) <= options.tolerance &&
        Math.abs(data[index + 1]! - paint.green) <= options.tolerance &&
        Math.abs(data[index + 2]! - paint.blue) <= options.tolerance
    );
    if (match !== undefined) {
      counts[match[0]] = (counts[match[0]] ?? 0) + 1;
    }
  }
  return counts;
}
