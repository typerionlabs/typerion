import {afterEach, describe, expect, test, vi} from 'vite-plus/test';
import {commands} from 'vitest/browser';

import {createFirstRenderCapture} from '#/recordingCapture.ts';
import {readRecordedView, serializeRecordedView} from '#/recordingCodec.ts';
import {disposers, readCellResult, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('Lua lane', () => {
  test('reads retained row columns across languages and refreshes them after a new run or drop', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'source', javascript: 'export const rows = JSON.parse(\'[{"mass":2,"name":"Mars"}]\');'}
    ]);
    expect((await runtime.host.readExportColumns('source', 'rows'))?.toSorted()).toEqual(['mass', 'name']);
    await runAndWait(runtime, [{name: 'source', language: 'lua', source: 'return {rows={{period=687}}}'}]);
    expect(await runtime.host.readExportColumns('source', 'rows')).toEqual(['period']);
    await runAndWait(runtime, [{name: 'source', language: 'lua', source: 'return {rows={{moons=2}}}'}]);
    expect(await runtime.host.readExportColumns('source', 'rows')).toEqual(['moons']);
    runtime.host.dropCells(['source']);
    expect(await runtime.host.readExportColumns('source', 'rows')).toBeUndefined();
  });

  test('gives Lua record columns one sorted order on every run, whatever Lua’s hash order', async () => {
    const runtime = startRuntime();
    const names = [
      'share',
      'hour',
      'total',
      'errors',
      'kind',
      'level',
      'message',
      'day',
      'count',
      'alpha',
      'zeta',
      'mid'
    ];
    const source = `return {rows={{${names.map((name, index) => `${name}=${index}`).join(', ')}}}}`;
    for (let run = 0; run < 2; run += 1) {
      await runAndWait(runtime, [{name: 'source', language: 'lua', source: `${source}${' '.repeat(run)}`}]);
      expect(await runtime.host.readExportColumns('source', 'rows')).toEqual(names.toSorted());
    }
  });

  test('preloads Lua only for a Lua manifest without executing its held cells', async () => {
    await commands.watchRequests();
    const runtime = startRuntime();
    const plainRun = runtime.host.run([{name: 'plain', javascript: 'export const answer=1;'}], undefined, {
      heldCells: ['plain']
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === plainRun);
    runtime.host.preloadEngine('lua');
    runtime.host.startCells(['plain']);
    await runtime.waitFor(message => message.type === 'cell-finished' && message.name === 'plain');
    expect((await commands.readRequests()).filter(url => /luaWorker|glue.*\.wasm/.test(url))).toEqual([]);
    const runId = runtime.host.run(
      [{name: 'held', language: 'lua', source: 'return {answer=42}'}],
      undefined,
      {heldCells: ['held']}
    );
    runtime.host.preloadEngine('lua');
    runtime.host.preloadEngine('lua');
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    await vi.waitFor(async () => {
      expect((await commands.readRequests()).filter(url => /glue.*\.wasm/.test(url))).toHaveLength(1);
    });
    expect(runtime.messages.filter(message => 'name' in message && message.name === 'held')).toEqual([]);
    runtime.host.startCells(['held']);
    await runtime.waitFor(message => readExport(message, 'held', 'answer') === '42');
    expect((await commands.readRequests()).filter(url => /glue.*\.wasm/.test(url))).toHaveLength(1);
  });

  test.each([
    {
      source: 'local actor = nil\nprint(actor.hp)',
      firstLine: "cell.probe.lua:2: attempt to index a nil value (local 'actor')"
    },
    {
      source: 'return {totals={1, label="sum"}}',
      firstLine:
        '$["values"]["totals"]: Value record keys must be strings (mixed array/record table); separate the array and record into named fields'
    }
  ])('keeps the Lua error message without generated frames: $source', async ({source, firstLine}) => {
    const runtime = startRuntime();
    await runAndWait(runtime, [{name: 'probe', language: 'lua', source}]);
    const failure = runtime.messages.find(message => message.type === 'cell-failed');
    expect(failure?.error.split('\n')[0]).toBe(firstLine);
    for (const frame of failure!.error.split('\n').slice(1)) {
      expect(frame).toMatch(/^(?:stack traceback:|\s+(?:cell|rock)\..*\.lua:\d+:)/);
    }
  });

  test('keeps native functions callable from another Lua cell and shares plain data', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'producer', language: 'lua', source: 'return {count=21, twice=function(n) return n*2 end}'},
      {
        name: 'consumer',
        language: 'lua',
        source: 'local p=require("cell.producer"); return {answer=p.twice(p.count)}'
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'consumer', 'answer') ?? [])).toEqual([
      '42'
    ]);
  });

  test('hands another Lua cell a class, instances, closures and coroutines as live values', async () => {
    const runtime = startRuntime();
    const point = (scale: number) => ({
      name: 'point',
      language: 'lua' as const,
      source: `
        local Point = {}
        Point.__index = Point
        Point.__lt = function(a, b) return a:len() < b:len() end
        function Point.new(x, y) return setmetatable({x = x * ${scale}, y = y * ${scale}}, Point) end
        function Point:len() return math.sqrt(self.x ^ 2 + self.y ^ 2) end
        local count = 0
        local function tick() count = count + 1; return count end
        local numbers = coroutine.wrap(function() for i = 1, 3 do coroutine.yield(i) end end)
        local loop = {}
        loop.self = loop
        return {Point = Point, origin = Point.new(0, 0), tick = tick, numbers = numbers, loop = loop, scale = ${scale}}
      `
    });
    const user = {
      name: 'user',
      language: 'lua' as const,
      source: `
        local shapes = require("cell.point")
        local a, b = shapes.Point.new(3, 4), shapes.origin
        assert(b < a and getmetatable(a) == shapes.Point and shapes.loop.self == shapes.loop)
        shapes.tick()
        return {len = a:len(), ticks = shapes.tick(), first = shapes.numbers()}
      `
    };
    const reader = {
      name: 'reader',
      javascript: "import {scale, origin} from 'cell:point'; export const seen = scale;"
    };
    await runAndWait(runtime, [point(1), user, reader]);
    expect(runtime.messages.flatMap(message => readExport(message, 'user', 'len') ?? [])).toEqual(['5']);
    expect(runtime.messages.flatMap(message => readExport(message, 'user', 'ticks') ?? [])).toEqual(['2']);
    expect(runtime.messages.flatMap(message => readExport(message, 'user', 'first') ?? [])).toEqual(['1']);
    const failures = runtime.messages.flatMap(message => (message.type === 'cell-failed' ? [message] : []));
    expect(failures.map(failure => failure.name)).toEqual(['reader']);
    expect(failures[0]?.error).toContain("export named 'origin'");

    await runAndWait(runtime, [point(2), user]);
    expect(runtime.messages.flatMap(message => readExport(message, 'user', 'len') ?? [])).toEqual([
      '5',
      '10'
    ]);
  });

  test('stops a Lua loop that never ends, then runs the other Lua cells and restores live imports', async () => {
    const runtime = startRuntime();
    const base = {
      name: 'base',
      language: 'lua' as const,
      source:
        'local Box = {}\nBox.__index = Box\nfunction Box:get() return self.v end\nreturn {box=setmetatable({v=21}, Box)}'
    };
    const spin = {
      name: 'spin',
      language: 'lua' as const,
      source: 'local box = require("cell.base").box\nwhile true do end\nreturn {}'
    };
    const other = {
      name: 'other',
      language: 'lua' as const,
      source: 'return {answer=require("cell.base").box:get() * 2}'
    };
    const runId = runtime.host.run([base, spin, other]);
    await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'spin');
    runtime.host.stopCell('spin');
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    await runtime.waitFor(message => readExport(message, 'other', 'answer') === '42');
    const stopped = runtime.messages.find(
      message => message.type === 'cell-failed' && message.name === 'spin'
    );
    expect(stopped?.type === 'cell-failed' && stopped.error).toBe(
      'This cell was stopped before it finished. Lua starts afresh for the next run.'
    );
    expect(
      runtime.messages.filter(message => message.type === 'cell-finished' && message.name === 'base').length
    ).toBeGreaterThanOrEqual(2);
  });

  test('keeps missing record fields absent and table cells null', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'source', javascript: 'export const row = {y: null}; export const slots = [1, null, 3];'},
      {
        name: 'lua',
        language: 'lua',
        source: `
          local input = require("cell.source")
          local values = require("typerion.value")
          assert(input.row.y == nil and not input.row.y)
          assert(#input.slots == 3 and input.slots[2] == values.null)
          assert(tostring(input.slots[2]) == "null" and input.slots[2])
          local rows = values.rows({{}}, {{name="y", type="text", hasBlank=true}})
          return {record=input.row, slots=input.slots, rows=rows}
        `
      },
      {
        name: 'reader',
        javascript: `
          import {record, slots, rows} from 'cell:lua';
          export const passed = record.y === undefined && !Object.hasOwn(record, 'y')
            && slots.length === 3 && slots[1] === null && rows[0].y === null;
        `
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'passed') ?? [])).toEqual([
      'true'
    ]);
  });

  test('retains a native function’s own imports after another cell runs', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'base', language: 'lua', source: 'return {count=21}'},
      {
        name: 'producer',
        language: 'lua',
        source: 'return {twice=function() return require("cell.base").count * 2 end}'
      },
      {name: 'other', language: 'lua', source: 'return {count=1}'},
      {name: 'consumer', language: 'lua', source: 'return {answer=require("cell.producer").twice()}'}
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'consumer', 'answer') ?? [])).toEqual([
      '42'
    ]);
  });

  test.each(['point', 'points'] as const)('shares and restores a Lua %s chart pick', async mode => {
    const runtime = startRuntime();
    const nameExpression =
      mode === 'point' ? 'picked.row?.name ?? null' : 'picked.rows.map(row => row.name).join(",")';
    await runAndWait(runtime, [
      {
        name: 'chart',
        language: 'lua',
        source: `
          local picked = require("typerion.view").chart({
            data={values={{name="one", x=1}, {name="two", x=2}}},
            mark="point", encoding={x={field="x", type="quantitative"}}
          }, {pick="${mode}"})
          return {picked=picked}
        `
      },
      {
        name: 'reader',
        javascript: `import {picked} from 'cell:chart'; export const names = ${nameExpression};`
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    const chart = runtime.messages.findLast(
      message => message.type === 'cell-finished' && message.name === 'chart'
    );
    if (chart?.type !== 'cell-finished') {
      throw new Error('Expected a completed chart.');
    }
    const control = chart.controls.find(control => control.kind === 'chartPick');
    if (control?.kind !== 'chartPick') {
      throw new Error('Expected a chart pick.');
    }
    expect(control.rowCount).toBe(2);
    const part =
      mode === 'point'
        ? ({kind: 'point', point: {series: 0, index: 1}} as const)
        : ({
            kind: 'points',
            points: [
              {series: 0, index: 0},
              {series: 0, index: 1}
            ]
          } as const);
    const expected = mode === 'point' ? '"two"' : '"one,two"';
    const received = runtime.waitFor(message => readExport(message, 'reader', 'names') === expected);
    runtime.host.setControl('chart', control.id, {bindingId: control.bindingId, pick: [part]});
    await received;
  });

  test.each(['', ', pick="point"'])('uses chart alt as the accessible description%s', async pick => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'chart',
        language: 'lua',
        source: `require("typerion.view").chart({
        description="Authored fallback", data={values={{x=1}}}, mark="point",
        encoding={x={field="x",type="quantitative"}}
      }, {alt="Observed values"${pick}}); return {}`
      }
    ]);
    const chart = runtime.messages.findLast(
      message => message.type === 'cell-finished' && message.name === 'chart'
    );
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    if (chart?.type !== 'cell-finished' || chart.display?.kind !== 'vega-lite') {
      throw new Error('Expected a Vega-Lite figure.');
    }
    expect(JSON.parse(chart.display.specJson).description).toBe('Observed values');
  });

  test('shows standalone Lua images from raster data, native bytes and SVG sources', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 3;
    const uri = canvas.toDataURL('image/png');
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'source',
        javascript: `export const png = Uint8Array.from(atob("${uri.split(',')[1]}"), c => c.charCodeAt(0));`
      },
      {name: 'raster', language: 'lua', source: `require("typerion.view").image("${uri}"); return {}`},
      {
        name: 'bytes',
        language: 'lua',
        source: 'require("typerion.view").image(require("cell.source").png); return {}'
      },
      {
        name: 'vector',
        language: 'lua',
        source: 'require("typerion.view").image([[<svg viewBox="0 0 2 3"><circle r="1"/></svg>]]); return {}'
      },
      {
        name: 'file',
        language: 'lua',
        source: `
        local file = assert(io.open("/tmp/image.svg", "w"))
        file:write([[<svg viewBox="0 0 2 3"><circle r="1"/></svg>]])
        file:close()
        require("typerion.view").image("/tmp/image.svg")
        return {}
      `
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    const cells = runtime.messages.filter(message => message.type === 'cell-finished');
    for (const name of ['raster', 'bytes']) {
      expect(cells.find(cell => cell.name === name)?.display).toMatchObject({
        kind: 'svg',
        markup: expect.stringContaining('viewBox="0 0 2 3"')
      });
      expect(cells.find(cell => cell.name === name)?.display).toMatchObject({
        markup: expect.stringContaining(`href="${uri}"`)
      });
    }
    for (const name of ['vector', 'file']) {
      expect(cells.find(cell => cell.name === name)?.display).toEqual({
        kind: 'svg',
        markup: '<svg viewBox="0 0 2 3"><circle r="1"/></svg>'
      });
    }
  });

  test('shows SVG, Vega-Lite, tables and value controls', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'svg', language: 'lua', source: 'require("typerion.view").svg("<svg></svg>"); return {}'},
      {
        name: 'chart',
        language: 'lua',
        source:
          'require("typerion.view").chart({data={values={{x=1}}},mark="point",encoding={x={field="x",type="quantitative"}}}); return {}'
      },
      {name: 'table', language: 'lua', source: 'require("typerion.view").table({{x=1},{x=2}}); return {}'},
      {
        name: 'control',
        language: 'lua',
        source:
          'local n=require("typerion.input").slider({min=0,max=10,value=5,label="Amount"}); return {n=n}'
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    const finished = runtime.messages.flatMap(message => {
      const cell = readCellResult(message);
      return cell === undefined ? [] : [cell];
    });
    expect(finished.find(cell => cell.name === 'svg')).toMatchObject({display: {kind: 'svg'}});
    expect(finished.find(cell => cell.name === 'chart')).toMatchObject({display: {kind: 'vega-lite'}});
    expect(finished.find(cell => cell.name === 'table')).toMatchObject({display: {kind: 'table'}});
    expect(runtime.messages.flatMap(message => readExport(message, 'control', 'n') ?? [])).toEqual(['5']);
  });

  test('keeps ordinary records with capability-like keys as plain data', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'source',
        javascript: 'export const data = {__typerion_pick: "ordinary", __typerion_file: "ordinary"};'
      },
      {
        name: 'lua',
        language: 'lua',
        source:
          'local data=require("cell.source").data; return {data=data, plain=getmetatable(data)==nil and data.contains==nil}'
      },
      {
        name: 'reader',
        javascript:
          'import {data} from "cell:lua"; export const pick = data.__typerion_pick; export const file = data.__typerion_file;'
      }
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'lua', 'plain') ?? [])).toEqual(['true']);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'pick') ?? [])).toEqual([
      '"ordinary"'
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'file') ?? [])).toEqual([
      '"ordinary"'
    ]);
  });

  test('refuses class instances and symbol-keyed records before crossing into Lua', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'class-source',
        javascript: 'class C { constructor() { this.x = 1; } } export const value = new C();'
      },
      {name: 'symbol-source', javascript: 'export const value = {[Symbol("x")]: 1, ok: 2};'},
      {name: 'class-reader', language: 'lua', source: 'return {value=require("cell.class-source").value}'},
      {name: 'symbol-reader', language: 'lua', source: 'return {value=require("cell.symbol-source").value}'}
    ]);
    const failures = runtime.messages.filter(message => message.type === 'cell-failed');
    expect(failures.find(message => message.name === 'class-reader')?.error).toMatch(/value.*C.*plain data/);
    expect(failures.find(message => message.name === 'symbol-reader')?.error).toMatch(
      /value.*symbol key.*plain data/
    );
  });

  test('preserves the control name and rejected value in an uncaught host refusal', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'invalid-clock',
        language: 'lua',
        source: 'require("typerion.input").datetime({value="not-a-clock",timeZone="UTC"})'
      }
    ]);
    const failure = runtime.messages
      .filter(message => message.type === 'cell-failed')
      .find(message => message.name === 'invalid-clock');
    expect(failure?.error).toContain('datetime');
    expect(failure?.error).toContain('not-a-clock');
  });

  test('keeps control IDs after a caught refusal and distinguishes absent and empty labels', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'controls',
        language: 'lua',
        source: `
        local ui = require("typerion.input")
        local ok = pcall(function() ui.slider({min=10, max=0, value=5}) end)
        local first = ui.slider({min=0, max=10, value=2})
        local second = ui.slider({min=0, max=10, value=3, label=""})
        return {caught=not ok, first=first, second=second}
      `
      }
    ]);
    const initial = runtime.messages
      .filter(message => message.type === 'cell-finished')
      .findLast(message => message.name === 'controls');
    expect(initial?.controls.map(control => [control.id, control.label])).toEqual([
      [0, undefined],
      [1, '']
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'controls', 'caught') ?? [])).toEqual([
      'true'
    ]);
    const moved = runtime.waitFor(message => readExport(message, 'controls', 'second') === '7');
    runtime.host.setControl('controls', 1, 7);
    await moved;
  });

  test('passes a chosen reader file between Lua cells without re-staging its native binding', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'producer',
        language: 'lua',
        source: 'return {file=require("typerion.input").file({label="Upload"})}'
      },
      {
        name: 'consumer',
        language: 'lua',
        source: `
        local file = require("cell.producer").file
        if not file then return {content="none"} end
        local opened = assert(io.open(file.path, "rb"))
        local content = opened:read("*a")
        opened:close()
        return {content=content}
      `
      }
    ]);
    const producer = runtime.messages
      .filter(message => message.type === 'cell-finished')
      .findLast(message => message.name === 'producer');
    const chooser = producer?.controls.find(control => control.kind === 'file');
    if (chooser === undefined) {
      throw new Error('The Lua cell drew no file control.');
    }
    const received = runtime.waitFor(message => readExport(message, 'consumer', 'content') === '"hello"');
    runtime.host.setControl('producer', chooser.id, {
      files: [new File(['hello'], 'notes.txt', {type: 'text/plain'})],
      key: chooser.key,
      revision: 1
    });
    await received;
  });

  test('records and restores a published Lua figure', async () => {
    const runtime = startRuntime();
    const identity = {
      notebookHash: 'a'.repeat(64),
      frameCssHash: 'b'.repeat(64),
      cellNames: new Set(['figure'])
    };
    const runId = runtime.host.run([
      {
        name: 'figure',
        language: 'lua',
        source: 'require("typerion.view").svg("<svg></svg>"); return {answer=42}'
      }
    ]);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const capture = createFirstRenderCapture({runId, identity});
    for (const message of runtime.messages) {
      capture.observe(message);
    }
    const captured = capture.finish();
    const {manifest, assets} = await serializeRecordedView(captured);
    const {snapshot} = await readRecordedView(manifest, identity, async hash => assets.get(hash));
    expect(snapshot.cells.get('figure')).toMatchObject({
      status: 'finished',
      display: {kind: 'svg', markup: '<svg></svg>'},
      exports: [{name: 'answer', preview: '42'}]
    });
  });
});
