import {RECORDED_DRAWING_APPEARANCES, RECORDED_DRAWING_WIDTHS} from '@typerionlabs/runtime/recording';
import {chromium, firefox} from 'playwright-core';
import type {Browser} from 'playwright-core';
import {afterAll, beforeAll, expect, test} from 'vite-plus/test';

import evidence from '#/record/drawnContent.fixture.json';
import {
  compareDrawnContent,
  computeDrawingEligibility,
  readDrawnContent,
  scaleDrawnGeometry
} from '#/record/drawnContent.ts';
import type {DrawnContent, DrawingProof, DrawingWidthCheck} from '#/record/drawnContent.ts';

/*
 * Types.
 */

type Measurement = (typeof evidence.cases)[number]['first'];

/*
 * Constants.
 */

const browser = {current: undefined as Browser | undefined};

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="220" viewBox="0 0 640 220">
  <g class="plot"><path d="M40,30H580V180H40Z" fill="none" stroke="currentColor"/></g>
  <g class="tick"><text x="40" y="195" font-size="10">0</text></g>
  <g class="tick"><text x="570" y="195" font-size="10">60</text></g>
  <g class="legend" transform="translate(100,10)"><text font-size="12">Customers</text></g>
  <path d="M40,178L180,170L320,130L460,80L580,35" fill="none" stroke="currentColor"/>
</svg>`;

/*
 * Tests.
 */

beforeAll(async () => {
  browser.current = await chromium.launch({headless: true});
});
afterAll(async () => {
  await browser.current?.close();
});

for (const row of evidence.cases) {
  test(`${row.option} ${row.sample} at ${row.width}px ${row.option === 'A' ? 'rejects the wrong checkout drawing' : 'admits the native envelope'}`, () => {
    const differences = compareDrawnContent(fromMeasurement(row.first), fromMeasurement(row.live));
    if (row.option === 'A') {
      expect(differences.some(difference => difference.startsWith('ink.'))).toBe(true);
    } else {
      expect(differences).toEqual([]);
    }
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: drawn SVGs keep their anchors, ticks and type through the intrinsic envelope at every boundary`, async () => {
    const page = await requireBrowser().newPage({colorScheme: scheme});
    try {
      for (const width of RECORDED_DRAWING_WIDTHS) {
        await page.setViewportSize({width: Math.ceil(width), height: 500});
        await page.setContent(documentWithDrawing(DRAWING, width));
        const vector = await readDrawnContent(page);
        await page.locator('svg').evaluate(element => {
          const serialized = new XMLSerializer().serializeToString(element);
          const replacement = document.createElement('img');
          replacement.src = `data:image/svg+xml,${encodeURIComponent(serialized)}`;
          replacement.style.cssText = 'display:block;max-width:100%;height:auto;margin-inline:auto';
          element.replaceWith(replacement);
        });
        const raster = await readDrawnContent(page);
        expect(compareDrawnContent(raster, vector), `${width}px`).toEqual([]);
        expect(vector.tickCount).toBe(2);
        expect(vector.anchors.filter(anchor => anchor.kind === 'legend')).toHaveLength(1);
      }
    } finally {
      await page.close();
    }
  });
}

test('an SVG image measures only its active nested appearance', async () => {
  const page = await requireBrowser().newPage();
  const dark = DRAWING.replace(
    '</svg>',
    '<g class="tick"><text x="300" y="195" font-size="10">30</text></g></svg>'
  );
  const wrapper = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="220" viewBox="0 0 640 220"><style>.night{display:none}@media(prefers-color-scheme:dark){.day{display:none}.night{display:inline}}</style><g class="day">${DRAWING}</g><g class="night">${dark}</g></svg>`;
  try {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({colorScheme});
      await page.setContent(documentWithDrawing(wrapper, 390, 'image'));
      const first = await readDrawnContent(page);
      await page.setContent(documentWithDrawing(colorScheme === 'dark' ? dark : DRAWING, 390));
      const live = await readDrawnContent(page);
      expect(first.tickCount).toBe(colorScheme === 'dark' ? 3 : 2);
      expect(compareDrawnContent(first, live)).toEqual([]);
    }
  } finally {
    await page.close();
  }
});

for (const deviceScaleFactor of [1, 2]) {
  test(`fractional frame crops keep ink in CSS pixels at ${deviceScaleFactor}x device scale`, async () => {
    const page = await requireBrowser().newPage({deviceScaleFactor});
    try {
      await page.setContent(
        '<!doctype html><body style="margin:0;width:200.5px;height:100.5px"><svg width="200.5" height="100.5"><rect x="20" y="20" width="10" height="10" fill="red"/></svg></body>'
      );
      const drawing = await readDrawnContent(page);
      expect(drawing.ink).toEqual({x: 20, y: 20, width: 10, height: 10});
    } finally {
      await page.close();
    }
  });
}

test('Firefox measures ink with its native screenshot background on transparent and dark surfaces', async () => {
  const browser = await firefox.launch({headless: true});
  try {
    const page = await browser.newPage();
    for (const background of ['transparent', 'black']) {
      await page.setContent(
        `<body style="margin:0;width:200px;height:100px;background:${background}"><svg width="200" height="100"><rect x="20" y="20" width="10" height="10" fill="red"/></svg></body>`
      );
      expect((await readDrawnContent(page)).ink).toEqual({x: 20, y: 20, width: 10, height: 10});
    }
  } finally {
    await browser.close();
  }
});

test('admission requires every observed width and appearance and rejects late layout corrections', () => {
  const proofs = RECORDED_DRAWING_APPEARANCES.flatMap(appearance =>
    RECORDED_DRAWING_WIDTHS.map((width): DrawingProof => {
      const drawing: DrawnContent = {
        frame: {width, height: 245},
        ink: {x: 12, y: 12, width: Math.min(width - 24, 640), height: 200},
        anchors: [],
        tickCount: 0
      };
      return {appearance, width, first: drawing, live: drawing, settled: drawing};
    })
  );
  expect(computeDrawingEligibility('intrinsic-svg', proofs).isEligible).toBe(true);
  const antialiased = proofs.map((proof, index) => {
    if (index !== 0) {
      return proof;
    }
    const ink = proof.first.ink!;
    return {
      ...proof,
      first: {
        ...proof.first,
        ink: {x: ink.x - 1, y: ink.y - 1, width: ink.width + 2, height: ink.height + 2}
      }
    };
  });
  expect(computeDrawingEligibility('intrinsic-svg', antialiased).isEligible).toBe(true);
  const movedEdge = proofs.map((proof, index) => {
    if (index !== 0) {
      return proof;
    }
    const ink = proof.live.ink!;
    return {...proof, live: {...proof.live, ink: {...ink, x: ink.x + 1, width: ink.width + 1}}};
  });
  expect(computeDrawingEligibility('intrinsic-svg', movedEdge).isEligible).toBe(false);
  expect(
    computeDrawingEligibility(
      'intrinsic-svg',
      proofs.filter(proof => proof.appearance !== 'forced-dark')
    ).isEligible
  ).toBe(false);
  expect(
    computeDrawingEligibility(
      'intrinsic-svg',
      proofs.filter(proof => proof.width !== 519.5)
    ).isEligible
  ).toBe(false);
  expect(computeDrawingEligibility('responsive-layout', proofs)).toEqual({
    isEligible: false,
    reason: 'responsive-layout'
  });
  const corrected = proofs.map(proof =>
    proof.appearance === 'dark' && proof.width === 390
      ? {...proof, settled: {...proof.settled, ink: {x: 18, y: 12, width: 300, height: 200}}}
      : proof
  );
  expect(computeDrawingEligibility('intrinsic-svg', corrected).isEligible).toBe(false);
  const staleFrame = proofs.map(proof => {
    if (proof.width !== 519.5) {
      return proof;
    }
    const drawing = {...proof.first, frame: {...proof.first.frame, width: 520}};
    return {...proof, first: drawing, live: drawing, settled: drawing};
  });
  expect(computeDrawingEligibility('intrinsic-svg', staleFrame).isEligible).toBe(false);
});

test('full proofs at the widest and narrowest widths admit every width that a geometry check holds', () => {
  const drawing = (width: number): DrawnContent => ({
    frame: {width, height: 245},
    ink: {x: 12, y: 12, width: Math.min(width - 24, 640), height: 200},
    anchors: [{kind: 'legend', name: 'Customers', box: {x: 112, y: 22, width: 60, height: 14}, fontSize: 12}],
    tickCount: 2
  });
  const [narrowest] = RECORDED_DRAWING_WIDTHS;
  const widest = RECORDED_DRAWING_WIDTHS.at(-1)!;
  const proofs: readonly DrawingProof[] = [
    ...RECORDED_DRAWING_APPEARANCES.map(appearance => {
      const content = drawing(widest);
      return {appearance, width: widest, first: content, live: content, settled: content};
    }),
    {
      appearance: 'light',
      width: narrowest,
      first: drawing(narrowest),
      live: drawing(narrowest),
      settled: drawing(narrowest)
    }
  ];
  const checks: readonly DrawingWidthCheck[] = RECORDED_DRAWING_WIDTHS.slice(1, -1).map(width => {
    const {ink: _ink, ...geometry} = drawing(width);
    return {appearance: 'light', width, expected: geometry, live: geometry};
  });
  expect(computeDrawingEligibility('intrinsic-svg', proofs, checks)).toEqual({
    isEligible: true,
    verifier: 'drawn-content-v1',
    widths: RECORDED_DRAWING_WIDTHS
  });
  expect(computeDrawingEligibility('intrinsic-svg', proofs).isEligible).toBe(false);
  expect(
    computeDrawingEligibility(
      'intrinsic-svg',
      proofs,
      checks.filter(check => check.width !== 519.5)
    ).isEligible
  ).toBe(false);
  const movedLegend = checks.map(check => {
    if (check.width !== 600) {
      return check;
    }
    const legend = check.live.anchors[0]!;
    const moved = {...legend, box: {...legend.box, x: legend.box.x + 2}};
    return {...check, live: {...check.live, anchors: [moved]}};
  });
  expect(computeDrawingEligibility('intrinsic-svg', proofs, movedLegend).isEligible).toBe(false);
  const tallerFrame = checks.map(check => {
    if (check.width !== 768) {
      return check;
    }
    return {...check, live: {...check.live, frame: {...check.live.frame, height: 247}}};
  });
  expect(computeDrawingEligibility('intrinsic-svg', proofs, tallerFrame).isEligible).toBe(false);
  const otherWidth = checks.map(check => {
    if (check.width !== 519.5) {
      return check;
    }
    return {...check, live: {...check.live, frame: {...check.live.frame, width: 520}}};
  });
  expect(computeDrawingEligibility('intrinsic-svg', proofs, otherWidth).isEligible).toBe(false);
});

test('a drawing scales its anchors and type evenly into a smaller box', () => {
  expect(
    scaleDrawnGeometry(
      {
        frame: {width: 1000, height: 244},
        anchors: [{kind: 'text', name: '60', box: {x: 412, y: 22, width: 20, height: 10}, fontSize: 10}],
        tickCount: 1
      },
      {x: 162, y: 12, width: 676, height: 220},
      {x: 12, y: 12, width: 338, height: 110},
      {width: 362, height: 134}
    )
  ).toEqual({
    frame: {width: 362, height: 134},
    anchors: [{kind: 'text', name: '60', box: {x: 137, y: 17, width: 10, height: 5}, fontSize: 5}],
    tickCount: 1
  });
});

for (const change of [
  {
    name: 'legend anchor',
    markup: DRAWING.replace('translate(100,10)', 'translate(130,10)'),
    failure: 'Customers'
  },
  {
    name: 'tick count',
    markup: DRAWING.replace('<g class="tick"><text x="570" y="195" font-size="10">60</text></g>', ''),
    failure: 'ticks:'
  },
  {name: 'font size', markup: DRAWING.replaceAll('font-size="10"', 'font-size="8"'), failure: 'font size'},
  {name: 'plot anchor', markup: DRAWING.replace('M40,30H580V180H40Z', 'M50,30H580V180H50Z'), failure: 'plot'}
]) {
  test(`rejects a changed ${change.name} inside the same reserved box`, async () => {
    const page = await requireBrowser().newPage();
    try {
      await page.setContent(documentWithDrawing(DRAWING, 928, 'image'));
      const first = await readDrawnContent(page);
      await page.setContent(documentWithDrawing(change.markup, 928));
      const live = await readDrawnContent(page);
      expect(first.frame).toEqual(live.frame);
      expect(compareDrawnContent(first, live).some(difference => difference.includes(change.failure))).toBe(
        true
      );
    } finally {
      await page.close();
    }
  });
}

for (const kind of ['canvas', 'image', 'table', 'math', 'custom view'] as const) {
  test(`measures ${kind} ink instead of treating a stable frame as a stable drawing`, async () => {
    const page = await requireBrowser().newPage();
    const translationPx = 20;
    try {
      const surface = (): string => {
        if (kind === 'canvas') {
          return '<canvas width="200" height="200"></canvas>';
        }
        if (kind === 'image') {
          return `<img width="200" height="200" src="data:image/svg+xml,${encodeURIComponent(DRAWING)}">`;
        }
        if (kind === 'table') {
          return '<table><tr><td>Customers</td><td>27</td></tr></table>';
        }
        if (kind === 'math') {
          return '<math><msup><mi>x</mi><mn>2</mn></msup></math>';
        }
        return '<div style="width:80px;height:60px;background:currentColor"></div>';
      };
      await page.setContent(
        `<!doctype html><body style="margin:0;width:330px;height:250px"><main>${surface()}</main></body>`
      );
      await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        canvas?.getContext('2d')?.fillRect(20, 20, 100, 100);
      });
      const first = await readDrawnContent(page);
      await page.locator('main').evaluate((element, translationPx) => {
        element.style.transform = `translateX(${translationPx}px)`;
      }, translationPx);
      const live = await readDrawnContent(page);
      expect(first.frame).toEqual(live.frame);
      expect(live.ink!.x - first.ink!.x).toBe(translationPx);
    } finally {
      await page.close();
    }
  });
}

test('measuring an SVG image cannot execute its authored handlers in the reader document', async () => {
  const page = await requireBrowser().newPage();
  try {
    const markup = DRAWING.replace('<svg ', '<svg onload="parent.document.body.dataset.executed = 1" ');
    await page.setContent(documentWithDrawing(markup, 390, 'image'));
    await readDrawnContent(page);
    expect(await page.locator('body').getAttribute('data-executed')).toBeNull();
  } finally {
    await page.close();
  }
});

for (const [kind, markup] of [
  ['table', '<table><tr><td>Customers</td><td>27</td></tr></table>'],
  ['math', '<math><mi>x</mi><mo>+</mo><mn>2</mn></math>'],
  ['custom view', '<span>Customers: 27</span>']
] as const) {
  test(`rejects a ${kind} font correction even when its frame and ink bounds stay unchanged`, async () => {
    const page = await requireBrowser().newPage();
    try {
      await page.setContent(
        `<!doctype html><body style="margin:0;width:330px;height:240px"><main style="margin:12px;border:1px solid;width:300px;height:200px;font-size:20px">${markup}</main></body>`
      );
      const first = await readDrawnContent(page);
      await page.locator('main').evaluate(element => {
        element.style.fontSize = '16px';
      });
      const live = await readDrawnContent(page);
      expect(first.ink).toEqual(live.ink);
      expect(first.frame).toEqual(live.frame);
      expect(compareDrawnContent(first, live).some(difference => difference.includes('font size'))).toBe(
        true
      );
    } finally {
      await page.close();
    }
  });
}

test('fractional iframe slots keep their physical bounds despite rounded inner viewports', async () => {
  const page = await requireBrowser().newPage();
  try {
    await page.evaluate(() => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'width:519.5px;height:240px;border:0';
      frame.srcdoc =
        '<!doctype html><body style="margin:0;padding:12px"><svg width="100" height="100"><rect width="100" height="100" fill="red"/></svg></body>';
      document.body.append(frame);
    });
    await page.frameLocator('iframe').locator('svg').waitFor();
    const frame = page.frames()[1]!;
    expect((await readDrawnContent(frame)).frame).toEqual({width: 519.5, height: 240});
  } finally {
    await page.close();
  }
});

/*
 * Helpers.
 */

function fromMeasurement(measured: Measurement): DrawnContent {
  return {
    ...measured,
    anchors: [
      {
        kind: 'text',
        name: 'measured text scale',
        box: {x: 0, y: 0, width: 0, height: 0},
        fontSize: measured.fontSize
      }
    ]
  };
}

function requireBrowser(): NonNullable<typeof browser.current> {
  if (browser.current === undefined) {
    throw new Error('The drawn-content test browser has not started.');
  }
  return browser.current;
}

function documentWithDrawing(markup: string, width: number, kind: 'inline' | 'image' = 'inline'): string {
  const drawing = kind === 'image' ? `<img src="data:image/svg+xml,${encodeURIComponent(markup)}">` : markup;
  return `<!doctype html><body style="margin:0;padding:12px;box-sizing:border-box;width:${width}px;color:CanvasText;color-scheme:light dark"><style>svg,img{display:block;max-width:100%;height:auto;margin-inline:auto}</style>${drawing}</body>`;
}
