import {loadLuaPackageFiles} from '@typerionlabs/lua';
import type {LuaPackageEnvironment} from '@typerionlabs/lua';
import type {LuaEngine, LuaFactory} from 'wasmoon';
import wasmUrl from 'wasmoon/dist/glue.wasm?url';

import {createEngineLoading} from '#/sandbox/engineLoading.ts';
import {computeChartDisplay, computeSvgDisplay, describeOversizedFigure} from '#/sandbox/figures.ts';
import {createLaneDataFiles} from '#/sandbox/laneDataFiles.ts';
import type {LaneDataFileSystem} from '#/sandbox/laneDataFiles.ts';
import {answerLaneRuns, postLaneReply} from '#/sandbox/laneWorker.ts';
import {createLogQueue} from '#/sandbox/logQueue.ts';
import {createLuaCapabilityScopes} from '#/sandbox/lua/luaCapabilityScopes.ts';
import {createLuaFiles} from '#/sandbox/lua/luaFiles.ts';
import {computeLuaImage} from '#/sandbox/lua/luaImage.ts';
import {createLuaPicks} from '#/sandbox/lua/luaPicks.ts';
import RUN_CELL from '#/sandbox/lua/runCell.lua?raw';
import {decode, encode, runEncoded, setAscii} from '#/sandbox/lua/value-codec.js';
import VALUE_CODEC from '#/sandbox/lua/value-codec.lua?raw';
import {createNativeControls} from '#/sandbox/nativeControls.ts';
import type {NativeControls, NativeStart} from '#/sandbox/nativeControls.ts';
import {createNativeTableScope} from '#/sandbox/nativeTable.ts';
import type {NativeTableScope} from '#/sandbox/nativeTable.ts';
import type {PickData} from '#/sandbox/pickValue.ts';
import {createReaderFileKey, createReaderFileStager} from '#/sandbox/readerFiles.ts';
import type {ReaderFileResolver} from '#/sandbox/readerFiles.ts';
import {requestVegaAxes} from '#/sandbox/requestVegaAxes.ts';
import type {LaneInput, LaneNotebookFiles, LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';
import type {NativeFileControl, NativeValueControl} from '#/schemas/controls.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';
import type {RunLoading} from '#/schemas/messages.ts';

type Engine = {
  factory: LuaFactory;
  lua: LuaEngine;
  files: {
    sync: (id: number, files: LaneNotebookFiles) => Promise<Extract<LaneReply, {type: 'fatal'}> | undefined>;
  };
  readerFiles: {
    read: ReaderFileResolver;
    drop: (modulePath: string, generation?: number) => Promise<void>;
    stage: (
      modulePath: string,
      generation: number,
      livePaths: readonly string[],
      references?: LaneRunRequest['fileReferences'],
      controls?: LaneRunRequest['fileControls']
    ) => Promise<void>;
    bind: (
      modulePath: string,
      generation: number,
      inputs: Readonly<Record<string, LaneInput>>,
      occurrences?: LaneRunRequest['fileOccurrences']
    ) => void;
    settle: (
      modulePath: string,
      generation: number,
      inputs: LaneRunRequest['inputFileReferences'],
      starts: LaneRunRequest['fileControls'],
      controls: readonly NativeFileControl[]
    ) => Promise<void>;
  };
};
type HostCall = (operation: string, wire: string) => string;
type RunContext = {
  request: LaneRunRequest<'lua'>;
  controls: NativeControls;
  table: NativeTableScope;
  result: {display?: FigureValue | Promise<FigureValue>; pickId?: string};
  fileCalls: {items: readonly NativeFileControl[]};
  fileOwner: string;
};
type RunState = {lua?: LuaEngine; scope: boolean; pending: boolean};

const state: {engine?: Promise<Engine>; host?: HostCall; readFile?: ReaderFileResolver; lua?: LuaEngine} = {};
const capabilities = createLuaCapabilityScopes(async () => {
  if (state.lua === undefined) {
    return new Set<string>();
  }
  const live = decode(runEncoded(state.lua, 'return __typerion_live_capabilities()'));
  if (!Array.isArray(live) || !live.every(token => typeof token === 'string')) {
    throw new Error('Lua returned unreadable capability identities.');
  }
  return new Set<string>(live);
});
const fileValues = createLuaFiles((modulePath, generation, key) => {
  if (state.readFile === undefined) {
    throw new Error('This file is no longer loaded. Run the cell that imports it again.');
  }
  return state.readFile(modulePath, generation, key);
}, capabilities.own);
const picks = createLuaPicks(capabilities.own);
const logs = createLogQueue((cellName, generation, entries, omitted) =>
  postLaneReply({type: 'log', cellName, generation, entries: [...entries], omitted})
);
const packageSources = new Map<string, Promise<Readonly<Record<string, string>>>>();
const packageOwners = new Map<string, string>();
const NO_PACKAGE_SOURCES: Readonly<Record<string, string>> = {};
const engineLoading = createEngineLoading('Lua');

answerLaneRuns(runCell, dropCell, undefined, undefined, undefined, readEngine);

function readChartPick(control: NativeStart): PickData {
  if (control.kind !== 'chartPick' || control.value === undefined) {
    throw new Error('The Lua chart did not return its pick.');
  }
  return control.value as PickData;
}

function failedLuaRun(
  error: unknown,
  request: LaneRunRequest<'lua'>,
  fileCalls: RunContext['fileCalls'],
  controls: NativeControls
): LaneReply {
  return {
    type: 'failed',
    id: request.id,
    error: (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH),
    isFatal: false,
    fileControls: fileCalls.items,
    valueControls: controls.calls()
  };
}

function createLuaHost({request, controls, table, result, fileCalls, fileOwner}: RunContext): HostCall {
  const chart = (data: Record<string, unknown>): unknown => {
    const {alt, ...options} = data.options as Record<string, unknown>;
    result.display = computeLuaChart(data.spec, alt);
    if (options.pick === undefined || options.pick === null) {
      return null;
    }
    const control = controls.make('chartPick', data.id as number, data.nth as number, {
      ...options,
      specJson: result.display.specJson
    });
    const pick = picks.remember(readChartPick(control));
    result.pickId = pick.__typerion_pick as string;
    return pick;
  };
  const handlers: Record<string, (data: Record<string, unknown>) => unknown> = {
    log: data => {
      logs.add(request.cellName, request.generation, 'log', data.text as string);
      return null;
    },
    pickContains: data => picks.contains(data.id as string, data.args as readonly unknown[]),
    file: data => {
      const made = fileValues.createControl(
        fileOwner,
        request.generation,
        request.fileControls ?? [],
        fileCalls.items,
        data.id as number,
        data.nth as number,
        data.options as Record<string, unknown>
      );
      fileCalls.items = [...fileCalls.items, made.call];
      return made.selected;
    },
    control: data =>
      controls.make(
        data.kind as NativeValueControl['kind'],
        data.id as number,
        data.nth as number,
        data.options as Record<string, unknown>
      ),
    chart,
    svg: data => {
      result.display = computeSvgDisplay(data.markup);
      return null;
    },
    image: data => {
      const display = computeLuaImage(data.source);
      // A later face can replace this image before its decode settles.
      void display.catch(() => undefined);
      result.display = display;
      return null;
    },
    table: data => {
      const options = data.options as {select?: 'one' | 'many'; key?: string};
      return table.prepare(data.rows)(options.select, options.key);
    }
  };
  return (operation, wire) => {
    const data = decode(wire) as Record<string, unknown>;
    if (!Object.hasOwn(handlers, operation)) {
      throw new Error(`Unknown Lua helper: ${operation}`);
    }
    return encode(handlers[operation]!(data));
  };
}

function computeLuaChart(spec: unknown, alt: unknown): Extract<FigureValue, {kind: 'vega-lite'}> {
  if (alt !== undefined && typeof alt !== 'string') {
    throw new TypeError("chart's alt must be a string.");
  }
  const data = spec as Record<string, unknown>;
  return computeChartDisplay(alt === undefined ? data : {...data, description: alt});
}

/** @sideEffect Rolls back pending Lua state while retaining committed module environments. */
async function abortLuaRun(runState: RunState): Promise<void> {
  if (runState.pending && runState.lua !== undefined) {
    runEncoded(runState.lua, 'return __typerion_abort()');
  }
  if (runState.scope) {
    await capabilities.abort();
  }
  prunePackageSources();
}

async function prepareLuaDisplay(
  controls: NativeControls,
  result: RunContext['result']
): Promise<FigureValue | undefined> {
  const prepared = await controls.prepareChart();
  if (result.pickId !== undefined && prepared !== undefined) {
    picks.update(result.pickId, prepared);
  }
  const display = await result.display;
  const oversized = describeOversizedFigure(display);
  if (oversized !== undefined) {
    throw new Error(oversized);
  }
  return display;
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  return 'code' in error && error.code === 'ENOENT';
}

async function readEngine(): Promise<Engine> {
  state.engine ??= (async () => {
    engineLoading.download();
    // Keep the Lua engine in its worker's lazy chunk, away from pages without Lua.
    const {LuaFactory} = await import('wasmoon');
    const factory = new LuaFactory(wasmUrl);
    await factory.getLuaModule();
    engineLoading.start();
    const lua = await factory.createEngine({enableProxy: false});
    const fs = (await factory.getLuaModule()).module.FS;
    const exists = (path: string): boolean => {
      try {
        fs.stat(path);
        return true;
      } catch (error) {
        if (isMissingFileError(error)) {
          return false;
        }
        throw error;
      }
    };
    const fileSystem: LaneDataFileSystem = {
      open: path => {
        const stream = fs.open(path, 'w');
        return {
          write: (bytes, position) => {
            if (fs.write(stream, bytes, 0, bytes.byteLength, position) !== bytes.byteLength) {
              throw new Error('Lua could not stage every byte of this reader file.');
            }
          },
          close: () => fs.close(stream)
        };
      },
      remove: paths => {
        for (const path of paths) {
          if (exists(path)) {
            fs.unlink(path);
          }
        }
      },
      protect: paths => {
        for (const path of paths) {
          fs.chmod(path, 0o444);
        }
      },
      makeFolder: path => {
        const parts = path.split('/').filter(Boolean);
        for (const [index] of parts.entries()) {
          const folder = '/' + parts.slice(0, index + 1).join('/');
          if (!exists(folder)) {
            fs.mkdir(folder);
          }
        }
      },
      setFolderMode: (paths, mode) => {
        for (const path of paths) {
          if (exists(path)) {
            fs.chmod(path, mode);
          }
        }
      }
    };
    const files = createLaneDataFiles(
      fileSystem,
      error => (error instanceof Error ? error.message : String(error)),
      postLaneReply
    );
    const readerFiles = createReaderFileStager(fileSystem);
    state.readFile = readerFiles.read;
    await factory.mountFile('/typerion-codec.lua', VALUE_CODEC);
    lua.global.set('__typerion_host', (operation: string, wire: string) => {
      if (state.host === undefined) {
        throw new Error('A Lua helper was called outside its cell run.');
      }
      return state.host(operation, wire);
    });
    runEncoded(lua, `package.path='/?.lua;'..package.path\n${RUN_CELL}\nreturn 'n'`);
    state.lua = lua;
    engineLoading.finish();
    return {factory, lua, files, readerFiles};
  })();
  return state.engine;
}

async function dropCell(request: {modulePath: string; generation: number}): Promise<void> {
  if (state.engine === undefined) {
    return;
  }
  const {lua} = await state.engine;
  setAscii(lua, '_wire', encode(request.modulePath));
  runEncoded(lua, 'return __typerion_drop(_wire)');
  await capabilities.drop(request.modulePath, request.generation);
  packageOwners.delete(request.modulePath);
  prunePackageSources();
}

async function runCell(request: LaneRunRequest<'lua'>): Promise<LaneReply> {
  const reportLoading = (loading: RunLoading): void => {
    postLaneReply({type: 'loading', id: request.id, loading});
  };
  const stopFollowing = engineLoading.follow(reportLoading);
  const controls = createNativeControls(request.valueStarts ?? [], (specJson, channels) =>
    requestVegaAxes(request.id, specJson, channels)
  );
  const table = createNativeTableScope(request.tablePicks);
  const result: {display?: FigureValue; pickId?: string} = {};
  const fileCalls: {items: readonly NativeFileControl[]} = {items: []};
  const fileOwner = createReaderFileKey();
  const runState: RunState = {scope: false, pending: false};
  try {
    const {factory, lua, files, readerFiles} = await readEngine();
    runState.lua = lua;
    const ended = await files.sync(request.id, request.notebookFiles);
    if (ended !== undefined) {
      return ended;
    }
    const packages = await readLuaPackageSources(request.languageInput.packages, reportLoading);
    capabilities.begin(request.generation, fileOwner, request.inputs);
    runState.scope = true;
    capabilities.own(() => readerFiles.drop(fileOwner, request.generation));
    await readerFiles.stage(
      fileOwner,
      request.generation,
      capabilities.fileOwners(),
      request.fileReferences,
      request.fileControls
    );
    readerFiles.bind(fileOwner, request.generation, request.inputs, request.fileOccurrences);
    (await factory.getLuaModule()).module.FS.chdir(request.notebookFiles.folder);
    state.host = createLuaHost({request, controls, table, result, fileCalls, fileOwner});
    const transportInputs = Object.fromEntries(
      Object.entries(request.inputs).map(([path, input]) => {
        if (input.language === 'lua' && input.modulePath !== undefined) {
          return [path, {...input, values: {}}];
        }
        return [path, input];
      })
    );
    setAscii(
      lua,
      '_wire',
      encode({
        cellName: request.cellName,
        modulePath: request.modulePath,
        source: request.source,
        packageKey: `${request.notebookFiles.folder}\0${packages.key}`,
        packageSources: packages.sources,
        inputs: picks.toLua(fileValues.toLua(transportInputs, fileOwner, request.generation))
      })
    );
    reportLoading({phase: 'executing'});
    const wire = runEncoded(lua, 'return __typerion_run(_wire)');
    runState.pending = true;
    const output = decode(wire) as {
      values: Record<string, unknown>;
      code: Record<string, string>;
    };
    const display = await prepareLuaDisplay(controls, result);
    await readerFiles.settle(
      fileOwner,
      request.generation,
      request.inputFileReferences,
      request.fileControls,
      fileCalls.items
    );
    const exports = picks.fromLua(fileValues.fromLua(output.values)) as Record<string, unknown>;
    runEncoded(lua, 'return __typerion_commit()');
    runState.pending = false;
    await capabilities.commit(request.modulePath);
    packageOwners.set(request.modulePath, packages.key);
    prunePackageSources();
    runState.scope = false;
    return {
      type: 'finished',
      id: request.id,
      exports,
      code: output.code,
      display,
      table: table.read(),
      fileControls: fileCalls.items,
      valueControls: controls.calls()
    };
  } catch (error) {
    await abortLuaRun(runState);
    return failedLuaRun(error, request, fileCalls, controls);
  } finally {
    stopFollowing();
    logs.flush(request.cellName);
    state.host = undefined;
    table.end();
  }
}

/** @sideEffect Fetches pinned sources once while cells retain their package environment. */
async function readLuaPackageSources(
  environment: LuaPackageEnvironment | undefined,
  onLoading: (loading: RunLoading) => void
): Promise<{readonly key: string; readonly sources: Readonly<Record<string, string>>}> {
  const packages = environment ?? [];
  const key = JSON.stringify(packages);
  if (packages.length === 0) {
    return {key, sources: NO_PACKAGE_SOURCES};
  }
  const pending =
    packageSources.get(key) ??
    loadPackageSources(packages, onLoading)
      .then(Object.fromEntries<string>)
      .catch(error => {
        packageSources.delete(key);
        throw error;
      });
  packageSources.set(key, pending);
  return {key, sources: await pending};
}

/** @sideEffect Reports a known uncached batch before fetching its pinned sources. */
function loadPackageSources(packages: LuaPackageEnvironment, onLoading: (loading: RunLoading) => void) {
  onLoading({phase: 'packages', names: packages.map(pin => pin.name)});
  return loadLuaPackageFiles(packages);
}

/** @sideEffect Releases source caches that no retained cell owns. */
function prunePackageSources(): void {
  const retained = new Set(packageOwners.values());
  for (const key of packageSources.keys()) {
    if (!retained.has(key)) {
      packageSources.delete(key);
    }
  }
}
