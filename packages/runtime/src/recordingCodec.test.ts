import {describe, expect, test, vi} from 'vite-plus/test';

import {MAX_FIGURE_ASSET_LENGTH} from '#/lib/recordedFigure.ts';
import {readRecordedView, serializeRecordedView} from '#/recordingCodec.ts';
import {FIGURE_CAPS} from '#/schemas/limits.ts';
import {RECORDED_DRAWING_WIDTHS} from '#/schemas/recordedAssets.ts';
import type {RecordedNativeDrawing} from '#/schemas/recordedAssets.ts';
import type {RecordedCellSnapshot, RecordedViewIdentity, RecordedViewSnapshot} from '#/schemas/recording.ts';
import {MAX_CELL_TEXT_LENGTH, MAX_RECORDED_TABLE_LENGTH, MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Constants.
 */

const NOTEBOOK_HASH = 'a'.repeat(64);
const FRAME_CSS_HASH = 'b'.repeat(64);
const OTHER_FRAME_CSS_HASH = 'c'.repeat(64);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>图 😀\n"</text></svg>';
const VEGA_SPEC = JSON.stringify({
  data: {values: [{x: 1, y: 2}]},
  mark: 'point',
  encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}}
});

const FINISHED: RecordedCellSnapshot = {
  status: 'finished',
  logs: [{level: 'info', text: 'newest result'}],
  omittedLogs: 3,
  exports: [{name: 'answer', preview: '42'}],
  controls: [
    {
      kind: 'slider',
      id: 0,
      label: 'Rate',
      min: 0,
      max: 10,
      step: 0.5,
      value: 2.5,
      defaultValue: 1,
      unit: undefined,
      scale: 'linear',
      isReversed: false
    },
    {
      kind: 'text',
      id: 1,
      label: undefined,
      value: 'reader text 😀',
      defaultValue: '',
      lines: 2,
      placeholder: undefined
    },
    {kind: 'toggle', id: 2, label: 'Enabled', value: true},
    {
      kind: 'file',
      id: 3,
      label: 'Source',
      accept: ['.csv'],
      count: 'one',
      value: [{name: 'sample.csv', size: 12, type: 'text/csv'}]
    }
  ],
  text: ['Answer: ', '42', '\u0000'],
  legend: [{ink: 'blue', label: 'Actual series'}],
  sizing: {
    view: [{fromWidth: 0, height: 120, slope: 0}],
    display: [{fromWidth: 320, height: 80, slope: 0.25}]
  },
  display: {kind: 'svg', markup: SVG}
};

const TABLE: RecordedCellSnapshot = {
  status: 'finished',
  logs: [],
  omittedLogs: 0,
  exports: [],
  controls: [],
  display: {
    kind: 'table',
    columns: [{name: 'value', align: 'end'}],
    rows: [['1'], ['2']],
    rowCount: 1000,
    selection: {mode: 'many', key: 'value'},
    pageRowIds: ['1', '2']
  }
};

const SNAPSHOT: RecordedViewSnapshot = {
  version: 2,
  notebookHash: NOTEBOOK_HASH,
  frameCssHash: FRAME_CSS_HASH,
  cells: new Map<string, RecordedCellSnapshot>([
    ['__proto__', FINISHED],
    ['constructor', FINISHED],
    ['toString', {...FINISHED, display: {kind: 'vega-lite', specJson: VEGA_SPEC}}],
    ['\u0000', TABLE],
    [
      'é',
      {
        status: 'failed',
        error: 'Actual failure',
        logs: [{level: 'error', text: 'failed here'}],
        omittedLogs: 1,
        controls: [],
        waitingForFile: 'Source'
      }
    ],
    ['e\u0301', {status: 'skipped', blockedBy: 'é', waitingForFile: 'Source', logs: [], omittedLogs: 0}],
    ['图 😀', {...FINISHED, display: undefined}]
  ]),
  omitted: ['pending'],
  images: [{src: 'original.jpg', width: 40, height: 80}]
};

const IDENTITY: RecordedViewIdentity = {
  notebookHash: NOTEBOOK_HASH,
  frameCssHash: FRAME_CSS_HASH,
  cellNames: new Set([...SNAPSHOT.cells.keys(), ...SNAPSHOT.omitted])
};

/*
 * Tests.
 */

test('refuses a view image whose content-addressed asset is not an image', async () => {
  const json = JSON.stringify({kind: 'vega-lite', specJson: VEGA_SPEC});
  const hash = await hashText(json);
  const snapshot = {
    ...SNAPSHOT,
    cells: new Map(SNAPSHOT.cells).set('图 😀', {
      ...FINISHED,
      display: undefined,
      viewImage: {hash, description: 'Saved canvas'}
    })
  };
  const {manifest, assets} = await serializeRecordedView(snapshot);
  const files = new Map(assets).set(hash, json);

  await expect(readRecordedView(manifest, IDENTITY, async key => files.get(key))).rejects.toThrow();
});

describe('recorded view JSON transport', () => {
  test('roundtrips raw names and genuine visible values with separate deduplicated figures', async () => {
    const {manifest, assets} = await serializeRecordedView(SNAPSHOT);
    const wire: unknown = JSON.parse(JSON.stringify(manifest));
    const loader = vi.fn(async (hash: string) => assets.get(hash));
    const {snapshot: restored} = await readRecordedView(wire, IDENTITY, loader);

    expect(restored).toEqual(SNAPSHOT);
    expect([...restored.cells.keys()]).toEqual([...SNAPSHOT.cells.keys()]);
    expect(manifest.cells.map(([name]) => name)).toEqual([...SNAPSHOT.cells.keys()]);
    expect(assets.size).toBe(2);
    expect(loader).toHaveBeenCalledTimes(2);
    for (const [hash, json] of assets) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(hash).toBe(await hashText(json));
      expect(JSON.parse(json)).toEqual(
        json.includes('"kind":"svg"') ? {kind: 'svg', markup: SVG} : {kind: 'vega-lite', specJson: VEGA_SPEC}
      );
    }
    const tableCell = manifest.cells.find(([name]) => name === '\u0000')?.[1];
    expect(tableCell).toEqual(TABLE);
    expect(tableCell?.status === 'finished' && tableCell.display).toMatchObject({
      kind: 'table',
      rows: [['1'], ['2']],
      rowCount: 1000
    });
  });

  test('keeps a whole table as a file named on its display, which reading the record never fetches', async () => {
    const whole = JSON.stringify({rowCount: 0, columns: []});
    const tables = new Map([['\u0000', whole]]);
    const {manifest, assets} = await serializeRecordedView(SNAPSHOT, tables);
    const loader = vi.fn(async (hash: string) => assets.get(hash));
    const {snapshot: restored} = await readRecordedView(
      JSON.parse(JSON.stringify(manifest)),
      IDENTITY,
      loader
    );
    const hash = await hashText(whole);

    expect(assets.get(hash)).toBe(whole);
    expect(restored.cells.get('\u0000')).toEqual({...TABLE, display: {...TABLE.display, whole: hash}});
    expect(loader).not.toHaveBeenCalledWith(hash);
  });

  test('leaves each figure by hash with its data, for a page to load its drawing apart', async () => {
    const data = {columns: [{name: 'x', align: 'end' as const}], rows: [['1']], rowCount: 1};
    const charted: RecordedCellSnapshot = {...FINISHED, display: {kind: 'svg', markup: SVG, data}};
    const snapshot = {...SNAPSHOT, cells: new Map([...SNAPSHOT.cells, ['toString', charted]])};
    const {manifest, assets} = await serializeRecordedView(snapshot);
    const loader = vi.fn(async (hash: string) => assets.get(hash));

    const {snapshot: restored} = await readRecordedView(manifest, IDENTITY, loader, 'by-hash');

    const hash = await hashText(JSON.stringify({kind: 'svg', markup: SVG, data}));
    expect(restored.cells.get('toString')).toEqual({...charted, display: {kind: 'figure', hash, data}});
    expect(restored.cells.get('__proto__')).toMatchObject({display: {kind: 'figure', dataError: undefined}});
    expect(restored.cells.get('\u0000')).toEqual(TABLE);
    await expect(
      readRecordedView(manifest, IDENTITY, async () => '{"kind":"svg","markup":""}', 'by-hash')
    ).rejects.toThrow(/SHA-256 mismatch/);
  });

  test('checks and deduplicates native SVG appearances while preserving the versioned envelope', async () => {
    const {manifest, assets} = await serializeRecordedView(SNAPSHOT);
    const light = JSON.stringify({kind: 'svg', markup: SVG});
    const dark = JSON.stringify({kind: 'svg', markup: SVG.replace('图', 'Dark 图')});
    const lightHash = await hashText(light);
    const darkHash = await hashText(dark);
    const native: RecordedNativeDrawing = {
      version: 1,
      envelope: {
        padding: 12,
        align: 'center',
        width: 'intrinsic-cap',
        height: 'aspect-ceil',
        intrinsicWidth: 640,
        intrinsicHeight: 220
      },
      fonts: [],
      appearances: {
        light: lightHash,
        dark: darkHash,
        'more-light': lightHash,
        'more-dark': darkHash,
        'forced-light': lightHash,
        'forced-dark': darkHash
      },
      eligibility: {isEligible: true, verifier: 'drawn-content-v1', widths: RECORDED_DRAWING_WIDTHS}
    };
    const image = {hash: lightHash, description: 'Saved drawing'};
    const recorded = {
      ...manifest,
      cells: manifest.cells.map(([name, cell]) => [
        name,
        name === '__proto__' && cell.status === 'finished'
          ? {...cell, display: {...cell.display, native, image}}
          : cell
      ])
    };
    const files = new Map([...assets, [lightHash, light], [darkHash, dark]]);
    const loader = vi.fn(async (hash: string) => files.get(hash));
    const {snapshot} = await readRecordedView(recorded, IDENTITY, loader, 'by-hash');
    expect(snapshot.cells.get('__proto__')).toMatchObject({display: {native}});
    expect(loader.mock.calls.filter(([hash]) => hash === lightHash)).toHaveLength(1);
    expect(loader.mock.calls.filter(([hash]) => hash === darkHash)).toHaveLength(1);
    const {snapshot: otherFrames} = await readRecordedView(
      recorded,
      {...IDENTITY, frameCssHash: OTHER_FRAME_CSS_HASH},
      async hash => files.get(hash),
      'by-hash'
    );
    expect(otherFrames.cells.get('__proto__')).toMatchObject({
      display: {native, image}
    });
    await expect(
      readRecordedView(
        recorded,
        IDENTITY,
        async hash => (hash === darkHash ? undefined : files.get(hash)),
        'by-hash'
      )
    ).rejects.toThrow(/Missing recorded figure asset/);
    await expect(
      readRecordedView(
        recorded,
        IDENTITY,
        async hash => (hash === darkHash ? light : files.get(hash)),
        'by-hash'
      )
    ).rejects.toThrow(/SHA-256 mismatch/);
    const specHash = await hashText(JSON.stringify({kind: 'vega-lite', specJson: VEGA_SPEC}));
    const nonSvg = {
      ...recorded,
      cells: manifest.cells.map(([name, cell]) => [
        name,
        name === '__proto__' && cell.status === 'finished'
          ? {
              ...cell,
              display: {
                ...cell.display,
                native: {...native, appearances: {...native.appearances, dark: specHash}}
              }
            }
          : cell
      ])
    };
    await expect(
      readRecordedView(nonSvg, IDENTITY, async hash => files.get(hash), 'by-hash')
    ).rejects.toThrow(/must be an SVG/);
  });

  test('refuses to record a figure left by hash, which has no drawing to keep', async () => {
    const deferred: RecordedCellSnapshot = {...FINISHED, display: {kind: 'figure', hash: 'c'.repeat(64)}};

    await expect(
      serializeRecordedView({...SNAPSHOT, cells: new Map([['figure', deferred]]), omitted: []})
    ).rejects.toThrow(/figure by hash/);
  });

  test('refuses a whole table longer than a record keeps', async () => {
    const tables = new Map([['\u0000', 'x'.repeat(MAX_RECORDED_TABLE_LENGTH + 1)]]);

    await expect(serializeRecordedView(SNAPSHOT, tables)).rejects.toThrow(/longer than a record keeps/);
  });

  test('preserves an empty notebook without asset lookups', async () => {
    const identity = {...IDENTITY, cellNames: new Set<string>()};
    const {manifest} = await serializeRecordedView({...SNAPSHOT, cells: new Map(), omitted: []});
    const loader = vi.fn(async () => undefined);
    const {snapshot} = await readRecordedView(JSON.parse(JSON.stringify(manifest)), identity, loader);
    expect(snapshot).toEqual({
      ...SNAPSHOT,
      cells: new Map(),
      omitted: []
    });
    expect(loader).not.toHaveBeenCalled();
  });

  test('requires visible outputs, not static prose or hidden cells, in the record partition', async () => {
    const identity = {
      ...IDENTITY,
      cellNames: new Set(['intro', 'hidden', 'figure']),
      expectedCellNames: new Set(['figure'])
    };
    const {manifest} = await serializeRecordedView({
      ...SNAPSHOT,
      cells: new Map(),
      omitted: ['figure']
    });
    expect((await readRecordedView(manifest, identity, async () => undefined)).snapshot.omitted).toEqual([
      'figure'
    ]);
    expect(
      (
        await readRecordedView(
          {...manifest, omitted: ['intro', 'hidden', 'figure']},
          identity,
          async () => undefined
        )
      ).snapshot.omitted
    ).toEqual(['figure']);
    await expect(
      readRecordedView({...manifest, omitted: []}, identity, async () => undefined)
    ).rejects.toThrow(/partition/);
  });

  test('refuses native File objects instead of serializing their capability', async () => {
    const file = new File([new Uint8Array([0, 255, 13])], 'notes.txt', {type: 'text/plain'});
    const cell: RecordedCellSnapshot = {
      ...FINISHED,
      display: undefined,
      controls: [{kind: 'file', id: 0, accept: ['.txt'], count: 'one', value: [file]}]
    };
    await expect(
      serializeRecordedView({...SNAPSHOT, cells: new Map([['figure', cell]]), omitted: []})
    ).rejects.toThrow(/Invalid recorded cell/);
  });

  test('refuses live recovery instead of serializing its authority', async () => {
    const cell = {
      ...FINISHED,
      recovery: [{kind: 'file', key: 'live-choice', revision: 1, files: []}]
    };
    await expect(
      serializeRecordedView({...SNAPSHOT, cells: new Map([['figure', cell]]), omitted: []})
    ).rejects.toThrow(/Invalid recorded cell.*recovery/);
  });
});

describe('stored recorded views', () => {
  // As a host stores it. A change to the shape that stops this reading must raise the version.
  const STORED_VERSION_2 = `{"version":2,"notebookHash":"${'a'.repeat(64)}","frameCssHash":"${'b'.repeat(64)}",
"cells":[["view",{"status":"finished","logs":[],"omittedLogs":0,"exports":[],"controls":[],"caption":"A view",
"sizing":{"view":[{"fromWidth":0,"height":120,"slope":0.5},{"fromWidth":640,"height":440,"slope":0}]}}],
["broken",{"status":"failed","logs":[{"level":"error","text":"No answer."}],"omittedLogs":0,"error":"No answer."}],
["planets",{"status":"finished","logs":[],"omittedLogs":0,"exports":[],"controls":[],
"display":{"kind":"table","columns":[{"name":"name","align":"start"}],"rows":[["Mars"]],"rowCount":1}}]],
"omitted":["later"]}`;

  test('a version 2 manifest as stored keeps reading, sizing pieces and tables without whole files', async () => {
    const {snapshot: view} = await readRecordedView(
      JSON.parse(STORED_VERSION_2),
      {
        notebookHash: NOTEBOOK_HASH,
        frameCssHash: FRAME_CSS_HASH,
        cellNames: new Set(['view', 'broken', 'planets', 'later'])
      },
      async () => undefined
    );

    expect(view.version).toBe(2);
    expect(view.cells.get('view')?.sizing).toEqual({
      view: [
        {fromWidth: 0, height: 120, slope: 0.5},
        {fromWidth: 640, height: 440, slope: 0}
      ]
    });
    expect(view.cells.get('broken')).toMatchObject({status: 'failed', error: 'No answer.'});
    expect(view.cells.get('planets')).toMatchObject({display: {kind: 'table', rows: [['Mars']]}});
    expect(view.omitted).toEqual(['later']);
  });
});

describe('stored recorded figures', () => {
  // As a host stores them. An SVG chart recorded before its marks were, and one recorded with them.
  const STORED_SVG = '{"kind":"svg","markup":"<svg xmlns=\\"http://www.w3.org/2000/svg\\"></svg>"}';
  const STORED_SVG_WITH_MARKS =
    '{"kind":"svg","markup":"<svg xmlns=\\"http://www.w3.org/2000/svg\\"></svg>",' +
    '"marks":[{"x":10,"y":20,"lines":["High: 2","Rain: 1"]},{"x":30,"y":5,"lines":["Kind: wet"],"box":[25,5,35,80]}]}';

  test.each([
    ['without marks', STORED_SVG, undefined],
    [
      'with marks',
      STORED_SVG_WITH_MARKS,
      [
        {x: 10, y: 20, lines: ['High: 2', 'Rain: 1']},
        {x: 30, y: 5, lines: ['Kind: wet'], box: [25, 5, 35, 80]}
      ]
    ]
  ])('an SVG figure stored %s keeps reading', async (_name, json, marks) => {
    const hash = await hashText(json);

    const {snapshot: view} = await readRecordedView(baseManifest(hash), singleIdentity(), async () => json);
    const cell = view.cells.get('figure');

    expect(cell?.status === 'finished' && cell.display).toMatchObject({kind: 'svg'});
    expect(cell?.status === 'finished' && cell.display?.kind === 'svg' && cell.display.marks).toEqual(marks);
  });
});

describe('the frames a record was measured with', () => {
  test.each([
    ['the same frames', FRAME_CSS_HASH, 'current'],
    ['other frames', OTHER_FRAME_CSS_HASH, 'other']
  ] as const)(
    'a record measured with %s keeps every value and height, and says so',
    async (_name, frameCssHash, frames) => {
      const {manifest, assets} = await serializeRecordedView(SNAPSHOT);

      const reading = await readRecordedView(
        JSON.parse(JSON.stringify(manifest)),
        {...IDENTITY, frameCssHash},
        async hash => assets.get(hash)
      );

      expect(reading).toEqual({snapshot: SNAPSHOT, frames});
    }
  );

  test.each([
    ['of other source', {notebookHash: 'c'.repeat(64)}, /identity/],
    ['of another version', {version: 3}, /version/],
    ['with a cell its page lacks', {cells: [['unknown', unreadableBody()]], omitted: []}, /name/]
  ])('a record %s is refused whatever its frames', async (_name, patch, message) => {
    const loader = vi.fn(async () => undefined);
    const identity = {...singleIdentity(), frameCssHash: OTHER_FRAME_CSS_HASH};

    await expect(readRecordedView({...baseManifest(), ...patch}, identity, loader)).rejects.toThrow(message);
    expect(loader).not.toHaveBeenCalled();
  });

  test('a record of other frames with a tampered figure is refused', async () => {
    const identity = {...singleIdentity(), frameCssHash: OTHER_FRAME_CSS_HASH};

    await expect(
      readRecordedView(baseManifest(), identity, async () => '{"kind":"svg","markup":"different"}')
    ).rejects.toThrow(/SHA-256 mismatch/);
  });
});

describe('recorded manifest boundary', () => {
  test.each([{version: 0}, {version: 1}, {version: 3}, {version: '2'}, {notebookHash: 'c'.repeat(64)}])(
    'refuses unsupported/stale headers before lookup: %j',
    async patch => {
      const loader = vi.fn(async () => undefined);
      await expect(readRecordedView({...baseManifest(), ...patch}, singleIdentity(), loader)).rejects.toThrow(
        /version|identity/
      );
      expect(loader).not.toHaveBeenCalled();
    }
  );

  test.each([
    {
      cells: [
        ['figure', unreadableBody()],
        ['figure', unreadableBody()]
      ],
      omitted: []
    },
    {cells: [['unknown', unreadableBody()]], omitted: ['other']},
    {cells: [['figure', unreadableBody()]], omitted: ['figure']},
    {cells: [['figure', unreadableBody()]], omitted: []},
    {cells: [], omitted: ['figure', 'figure']},
    {cells: [['figure', unreadableBody(), 'extra']], omitted: ['other']},
    {cells: [[42, unreadableBody()]], omitted: ['other']},
    {cells: [['figure', unreadableBody()]], omitted: ['unknown']}
  ])('rejects invalid name partitions before touching cell bodies: %#', async patch => {
    const identity = {...IDENTITY, cellNames: new Set(['figure', 'other'])};
    const loader = vi.fn(async () => undefined);
    await expect(readRecordedView({...baseManifest(), ...patch}, identity, loader)).rejects.toThrow(
      /partition|name|tuple/
    );
    expect(loader).not.toHaveBeenCalled();
  });

  test.each(['cells', 'omitted'] as const)('rejects a huge %s array before visiting entries', async field => {
    const huge: unknown[] = [];
    huge.length = 1_000_000;
    Object.defineProperty(huge, 0, {
      get() {
        throw new Error('Visited huge payload');
      }
    });
    const loader = vi.fn(async () => undefined);
    await expect(
      readRecordedView({...baseManifest(), [field]: huge}, singleIdentity(), loader)
    ).rejects.toThrow(/partition lengths/);
    expect(loader).not.toHaveBeenCalled();
  });

  test.each([
    '../figure.json',
    '/private/file.svg',
    'https://example.com/figure.json',
    'A'.repeat(64),
    '0'.repeat(63)
  ])('never gives a non-SHA256 reference to the loader: %s', async hash => {
    const loader = vi.fn(async () => undefined);
    await expect(readRecordedView(baseManifest(hash), singleIdentity(), loader)).rejects.toThrow(
      /Invalid recorded view/
    );
    expect(loader).not.toHaveBeenCalled();
  });

  test.each([
    {html: '<p>fake</p>'},
    {recovery: {revision: 1}},
    {nativePath: '/private/session'},
    {controlState: new Map()}
  ])('rejects unsupported cell fields: %j', async extra => {
    const loader = vi.fn(async () => undefined);
    const manifest = baseManifest();
    const cells = [['figure', {...manifest.cells[0][1], ...extra}]];
    await expect(readRecordedView({...manifest, cells}, singleIdentity(), loader)).rejects.toThrow(
      /Invalid recorded view/
    );
    expect(loader).not.toHaveBeenCalled();
  });

  test('rejects retained file authority and full-table backing data', async () => {
    const loader = vi.fn(async () => undefined);
    const cell = {...FINISHED, display: undefined};
    const file = {
      kind: 'file',
      id: 0,
      accept: ['.csv'],
      count: 'one',
      value: [],
      key: 'live-file',
      revision: 2
    };
    const table = TABLE.status === 'finished' ? TABLE.display : undefined;
    const invalidCells = [
      {...cell, controls: [file]},
      {...cell, display: {...table, tableId: 7}},
      {...cell, display: {...table, data: [['hidden whole table']]}},
      {...cell, display: {kind: 'svg', markup: SVG}},
      {...cell, display: {kind: 'figure', hash: '0'.repeat(64), chartId: 1}}
    ];
    for (const invalid of invalidCells) {
      await expect(
        readRecordedView({...baseManifest(), cells: [['figure', invalid]]}, singleIdentity(), loader)
      ).rejects.toThrow(/Invalid recorded view/);
    }
    expect(loader).not.toHaveBeenCalled();
  });
});

describe('recorded figure assets', () => {
  test('fails clearly for missing and tampered content rather than returning a partial view', async () => {
    await expect(readRecordedView(baseManifest(), singleIdentity(), async () => undefined)).rejects.toThrow(
      /Missing recorded figure asset/
    );
    await expect(
      readRecordedView(baseManifest(), singleIdentity(), async () => '{"kind":"svg","markup":"different"}')
    ).rejects.toThrow(/SHA-256 mismatch/);
    const {manifest, assets} = await serializeRecordedView(SNAPSHOT);
    const svgHash = await hashText(JSON.stringify({kind: 'svg', markup: SVG}));
    await expect(
      readRecordedView(manifest, IDENTITY, async hash => (hash === svgHash ? assets.get(hash) : undefined))
    ).rejects.toThrow(/Missing recorded figure asset/);
  });

  test('checks the exact UTF8 JSON bytes before attempting JSON parsing', async () => {
    const malformed = '{not JSON 图😀';
    await expect(readRecordedView(baseManifest(), singleIdentity(), async () => malformed)).rejects.toThrow(
      /SHA-256 mismatch/
    );
    const hash = await hashText(malformed);
    await expect(
      readRecordedView(baseManifest(hash), singleIdentity(), async () => malformed)
    ).rejects.toThrow(/Invalid JSON/);
  });

  test('rejects oversized text before JSON parsing or hashing', async () => {
    const oversized = ' '.repeat(MAX_FIGURE_ASSET_LENGTH + 1);
    await expect(readRecordedView(baseManifest(), singleIdentity(), async () => oversized)).rejects.toThrow(
      /length limit/
    );
  });

  test.each([
    {kind: 'svg', markup: SVG, chartId: 1},
    {kind: 'svg', markup: SVG, zoom: {isZoomed: true}},
    {kind: 'svg', markup: SVG, html: '<p>fake</p>'},
    {kind: 'svg', markup: SVG, recovery: {key: 'live'}},
    {kind: 'vega-lite', specJson: VEGA_SPEC, chartId: 2},
    {kind: 'table', columns: [], rows: [], rowCount: 0},
    {kind: 'html', html: '<p>fake</p>'}
  ])('rejects noncanonical or authority-bearing asset data: %j', async payload => {
    const json = JSON.stringify(payload);
    const hash = await hashText(json);
    await expect(readRecordedView(baseManifest(hash), singleIdentity(), async () => json)).rejects.toThrow(
      /Invalid recorded figure asset/
    );
  });

  test.each(['svg', 'vega-lite'] as const)('retains the actual %s figure cap after parsing', async kind => {
    const text = 'x'.repeat(FIGURE_CAPS[kind].length + 1);
    const payload = kind === 'svg' ? {kind, markup: text} : {kind, specJson: text};
    const json = JSON.stringify(payload);
    const hash = await hashText(json);
    await expect(readRecordedView(baseManifest(hash), singleIdentity(), async () => json)).rejects.toThrow(
      /Invalid recorded figure asset/
    );
  });

  test('accepts JSON-escaped text at the existing SVG cap', async () => {
    const markup = '\u0000'.repeat(FIGURE_CAPS.svg.length);
    const json = JSON.stringify({kind: 'svg', markup});
    const hash = await hashText(json);
    const {snapshot: result} = await readRecordedView(baseManifest(hash), singleIdentity(), async () => json);
    const cell = result.cells.get('figure');
    expect(cell?.status === 'finished' && cell.display).toEqual({kind: 'svg', markup});
  });

  test('roundtrips a complete escaped Plotly asset at the aggregate limit and refuses one more character', async () => {
    const rowCount = 100;
    const columns = Array.from({length: MAX_TABLE_COLUMNS}, (_, index) => ({
      name: `column${index}`,
      align: 'start' as const
    }));
    const emptyRows = Array.from({length: rowCount}, () => Array.from({length: MAX_TABLE_COLUMNS}, () => ''));
    const figure = {
      kind: 'plotly' as const,
      figureJson: '{"data":[{"type":"scatter","x":[1],"y":[2]}],"layout":{}}',
      plotlyVersion: '4.1.1',
      alt: '',
      data: {columns, rows: emptyRows, rowCount}
    };
    expect(MAX_FIGURE_ASSET_LENGTH).toBe(66_194_598);
    let remaining = MAX_FIGURE_ASSET_LENGTH - JSON.stringify(figure).length;
    const cellWidth = MAX_CELL_TEXT_LENGTH + 1;
    const escapedUnitLength = 6;
    const rows = emptyRows.map(row =>
      row.map(() => {
        const escaped = Math.min(cellWidth, Math.floor(remaining / escapedUnitLength));
        const plain = Math.min(cellWidth - escaped, remaining - escaped * escapedUnitLength);
        remaining -= escaped * escapedUnitLength + plain;
        return '\u0000'.repeat(escaped) + 'x'.repeat(plain);
      })
    );
    expect(remaining).toBe(0);
    const display = {...figure, data: {...figure.data, rows}};
    const cell: RecordedCellSnapshot = {
      status: 'finished',
      logs: [],
      omittedLogs: 0,
      exports: [],
      controls: [],
      display
    };
    const snapshot: RecordedViewSnapshot = {
      version: 2,
      notebookHash: NOTEBOOK_HASH,
      frameCssHash: FRAME_CSS_HASH,
      cells: new Map([['figure', cell]]),
      omitted: []
    };
    const {manifest, assets} = await serializeRecordedView(snapshot);
    expect(assets.size).toBe(1);
    const [hash, json] = [...assets][0];
    expect(json.length).toBe(MAX_FIGURE_ASSET_LENGTH);
    expect(hash).toBe(await hashText(json));
    const {snapshot: restored} = await readRecordedView(manifest, singleIdentity(), async key =>
      assets.get(key)
    );
    expect(restored).toEqual(snapshot);

    const digest = vi.spyOn(crypto.subtle, 'digest');
    try {
      const oversized = {...cell, display: {...display, alt: 'x'}};
      await expect(
        serializeRecordedView({...snapshot, cells: new Map([['figure', oversized]])})
      ).rejects.toThrow();
      expect(digest).not.toHaveBeenCalled();
    } finally {
      digest.mockRestore();
    }
  }, 120_000);
});

/*
 * Helpers.
 */

function singleIdentity(): RecordedViewIdentity {
  return {...IDENTITY, cellNames: new Set(['figure'])};
}

function baseManifest(hash = '0'.repeat(64)) {
  return {
    version: 2,
    notebookHash: NOTEBOOK_HASH,
    frameCssHash: FRAME_CSS_HASH,
    cells: [
      [
        'figure',
        {
          status: 'finished',
          logs: [],
          omittedLogs: 0,
          exports: [],
          controls: [],
          display: {kind: 'figure', hash}
        }
      ]
    ] as const,
    omitted: []
  };
}

function unreadableBody() {
  return {
    get status() {
      throw new Error('Traversed rejected cell body');
    }
  };
}

async function hashText(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
