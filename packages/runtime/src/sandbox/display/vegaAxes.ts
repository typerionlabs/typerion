/*
 * A Vega-Lite chart's axes and legend as a reader picks along them, read from the chart's own scales.
 * Vega runs here headless, with no renderer, so the runtime knows the axes when the cell finishes: the
 * page draws the pick's twins from them before the chart's frame has drawn anything, and the first
 * render records them.
 */

import {BUILTIN_DATA_FILES} from '#/sandbox/builtinData.ts';
import {parseSpec, useUtcForDays} from '#/sandbox/display/vegaDisplay.ts';
import {
  checkVegaFieldHoldsDays,
  readVegaEncoding,
  toVegaCategory as toCategory,
  toVegaNumber as toNumber
} from '#/sandbox/display/vegaEncoding.ts';
import type {VegaEncoding} from '#/sandbox/display/vegaEncoding.ts';
import {loadVegaEmbed, readVegaLite, readVegaViewClass} from '#/sandbox/display/vegaLibrary.ts';
import type {VegaEmbed} from '#/sandbox/display/vegaLibrary.ts';
import {CHART_LIBRARY_ORIGIN} from '#/sandboxConfig.ts';
import type {ChartCategory, ChartPickAxis, ChartPickChannel} from '#/schemas/chartPicks.ts';
import {CATEGORY_COLORS} from '#/theme.ts';

/*
 * Types.
 */

type VegaScale = ((value: unknown) => unknown) & {
  readonly type: string;
  readonly domain: () => readonly unknown[];
};

type VegaView = {
  readonly scale: (name: string) => VegaScale | undefined;
  readonly scenegraph: () => {readonly root: unknown};
};

/** A node of Vega's scene graph: a mark, or an item of one, holding its row as `datum`. */
type SceneNode = {
  readonly items?: readonly SceneNode[];
  readonly datum?: Readonly<Record<string, unknown>>;
};

/*
 * Constants.
 */

/** A clock component keeps a time-unit projection distinct from a calendar day. */
const CLOCK_UNIT_PATTERN = /hours|minutes|seconds/;

/** Vega's scale types that hold categories rather than a continuous extent. */
const CATEGORY_SCALES: ReadonlySet<string> = new Set(['band', 'point', 'ordinal']);

const TIME_SCALES: ReadonlySet<string> = new Set(['time', 'utc']);

/** How many charts' axes are remembered, for a cell that runs again over the same chart. */
const KNOWN_AXES_LIMIT = 32;

/** Axes retained by chart and channels for reruns of the same chart. */
const knownAxes = new Map<string, readonly ChartPickAxis[]>();

/*
 * Helpers.
 */

/**
 * Each picked channel's axis, in `channels`' order, read from the chart's scales once Vega has run
 * over its data. Throws in the author's words when the chart has no such axis.
 * @sideEffect Loads the pinned libraries, runs a headless Vega view, and caches the axes.
 */
export async function computeVegaAxes(
  specJson: string,
  channels: readonly ('x' | 'y' | 'color')[],
  signal?: AbortSignal
): Promise<readonly ChartPickAxis[]> {
  signal?.throwIfAborted();
  const embed = await waitForLibrary(signal);
  signal?.throwIfAborted();
  const prepared = useUtcForDays(parseSpec(specJson));
  const config = {range: {category: CATEGORY_COLORS}};
  const compiled = readVegaLite().compile(prepared, {config}).spec;
  const failure: {error?: unknown} = {};
  const sanitize = async (uri: string): Promise<{href: string}> => {
    try {
      const url = new URL(uri, document.baseURI);
      const isBuiltin =
        url.origin === location.origin &&
        Object.hasOwn(BUILTIN_DATA_FILES, url.pathname.slice(1)) &&
        url.search === '' &&
        url.hash === '';
      if ((!isBuiltin && url.origin !== CHART_LIBRARY_ORIGIN) || url.username !== '' || url.password !== '') {
        throw new Error('Chart data URL is outside the allowed origin.');
      }
      return {href: url.href};
    } catch (error) {
      failure.error = error;
      throw error;
    }
  };
  const load = async (uri: string): Promise<string> => {
    try {
      const {href} = await sanitize(uri);
      const response = await fetch(href, {credentials: 'omit', redirect: 'error', signal: signal ?? null});
      if (!response.ok) {
        throw new Error(`Chart data request failed: ${response.status}.`);
      }
      return await response.text();
    } catch (error) {
      failure.error = error;
      throw error;
    }
  };
  const NativeView = readVegaViewClass();
  const active: {view?: InstanceType<typeof NativeView>} = {};
  class HeadlessView extends NativeView {
    private finalized = false;

    constructor(runtime: unknown, options: unknown) {
      super(runtime, options);
      active.view = this;
    }

    override finalize(): void {
      if (this.finalized) {
        return;
      }
      this.finalized = true;
      super.finalize();
    }
  }
  const abort = (): void => active.view?.finalize();
  signal?.addEventListener('abort', abort, {once: true});
  try {
    signal?.throwIfAborted();
    const result = await embed(document.createElement('div'), prepared, {
      ast: true,
      actions: false,
      renderer: 'none',
      patch: value => value,
      tooltip: () => {},
      config,
      loader: {load, sanitize},
      viewClass: HeadlessView
    }).catch((error: unknown) => {
      active.view?.finalize();
      throw error;
    });
    const {view, finalize} = result;
    try {
      signal?.throwIfAborted();
      if (failure.error !== undefined) {
        throw failure.error;
      }
      const axes = channels.map(channel =>
        readAxis(view as unknown as VegaView, compiled, prepared, channel)
      );
      rememberAxes(computeAxesKey(specJson, channels), axes);
      return axes;
    } finally {
      finalize();
    }
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

async function waitForLibrary(signal: AbortSignal | undefined): Promise<VegaEmbed> {
  const loading = loadVegaEmbed();
  if (signal === undefined) {
    return loading;
  }
  signal.throwIfAborted();
  // The ES2023 target predates `Promise.withResolvers`.
  let reject!: (reason: unknown) => void;
  const aborted = new Promise<never>((_resolve, rejectAbort) => {
    reject = rejectAbort;
  });
  const abort = (): void => reject(signal.reason);
  signal.addEventListener('abort', abort, {once: true});
  try {
    return await Promise.race([loading, aborted]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

/** The cached axes for this chart, if any. @sideEffect Reads the axis cache. */
export function readKnownVegaAxes(
  specJson: string,
  channels: readonly ChartPickChannel[]
): readonly ChartPickAxis[] | undefined {
  return knownAxes.get(computeAxesKey(specJson, channels));
}

/** @sideEffect Writes `knownAxes`, forgetting the oldest past the limit. */
function rememberAxes(key: string, axes: readonly ChartPickAxis[]): void {
  knownAxes.delete(key);
  knownAxes.set(key, axes);
  const oldest = knownAxes.keys().next().value;
  if (knownAxes.size > KNOWN_AXES_LIMIT && oldest !== undefined) {
    knownAxes.delete(oldest);
  }
}

function computeAxesKey(specJson: string, channels: readonly ChartPickChannel[]): string {
  return `${channels.join(',')}\0${specJson}`;
}

/** @sideEffect Reads the running Vega view's scales and scene graph. */
function readAxis(
  view: VegaView,
  compiled: Readonly<Record<string, unknown>>,
  spec: Readonly<Record<string, unknown>>,
  channel: 'x' | 'y' | 'color'
): ChartPickAxis {
  const scaleNames = collectScaleNames(compiled);
  const scaleName = findScaleName(scaleNames, channel);
  if (scaleName === undefined) {
    throw new Error(computeMissingAxis(spec, channel));
  }
  const scale = view.scale(scaleName);
  if (scale === undefined) {
    throw new Error(computeMissingAxis(spec, channel));
  }
  const source = readVegaEncoding(spec, channel);
  const encoding = source?.definition;
  const title = readAxisTitle(encoding, compiled, scaleName, channel);
  if (CATEGORY_SCALES.has(scale.type)) {
    return channel === 'color'
      ? readCategoryColorAxis(view, scaleNames, title, encoding)
      : readCategoryAxis(scale, channel, title, encoding);
  }
  return readContinuousAxis(view, scale, channel, title, source);
}

function readAxisTitle(
  encoding: Readonly<Record<string, unknown>> | undefined,
  compiled: Readonly<Record<string, unknown>>,
  scaleName: string,
  channel: 'x' | 'y' | 'color'
): string {
  const field = typeof encoding?.field === 'string' ? encoding.field : undefined;
  const fallback = channel === 'color' ? 'Legend' : channel;
  return readTitle(encoding?.title) ?? findGuideTitle(compiled, scaleName) ?? field ?? fallback;
}

function readCategoryAxis(
  scale: VegaScale,
  channel: 'x' | 'y',
  title: string,
  encoding: Readonly<Record<string, unknown>> | undefined
): ChartPickAxis {
  const domain = scale.domain();
  return {
    channel,
    kind: 'category' as const,
    title,
    categories: domain.map(toCategory),
    isOrdered: checkIsOrdered(encoding)
  };
}

/**
 * A category is picked by value in every view that shows it. Repeated values keep their first swatch,
 * even when another view gives them a different color.
 * @sideEffect Reads the running Vega view's categorical color scales.
 */
function readCategoryColorAxis(
  view: VegaView,
  scaleNames: readonly string[],
  title: string,
  encoding: Readonly<Record<string, unknown>> | undefined
): ChartPickAxis {
  const categories: ChartCategory[] = [];
  const colors: string[] = [];
  const seen = new Set<string>();
  for (const scaleName of scaleNames) {
    if (scaleName !== 'color' && !scaleName.endsWith('_color')) {
      continue;
    }
    const scale = view.scale(scaleName);
    if (scale === undefined) {
      throw new Error(`This chart's color scale ${scaleName} could not be read.`);
    }
    if (!CATEGORY_SCALES.has(scale.type)) {
      continue;
    }
    for (const value of scale.domain()) {
      const category = toCategory(value);
      const key = String(category);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      categories.push(category);
      colors.push(String(scale(value)));
    }
  }
  return {channel: 'color', kind: 'category', title, categories, colors, isOrdered: checkIsOrdered(encoding)};
}

function checkIsOrdered(encoding: Readonly<Record<string, unknown>> | undefined): boolean {
  return encoding?.type === 'ordinal' || encoding?.type === 'temporal' || encoding?.type === 'quantitative';
}

function readContinuousAxis(
  view: VegaView,
  scale: VegaScale,
  channel: 'x' | 'y' | 'color',
  title: string,
  source: VegaEncoding | undefined
): ChartPickAxis {
  const domain = scale.domain();
  const extent: readonly [number, number] = [toNumber(domain[0]), toNumber(domain.at(-1))];
  const encoding = source?.definition;
  if (TIME_SCALES.has(scale.type)) {
    const timeUnit = encoding?.timeUnit;
    const unit = checkIsRecord(timeUnit) ? timeUnit.unit : timeUnit;
    const hasClockUnit = typeof unit === 'string' && CLOCK_UNIT_PATTERN.test(unit);
    const isDays = !hasClockUnit && checkVegaFieldHoldsDays(encoding?.field, source?.rows);
    return {channel, kind: 'time', title, extent, isDays};
  }
  return readNumberAxis(view, channel, title, extent, encoding);
}

function readNumberAxis(
  view: VegaView,
  channel: 'x' | 'y' | 'color',
  title: string,
  extent: readonly [number, number],
  encoding: Readonly<Record<string, unknown>> | undefined
): ChartPickAxis {
  const field = typeof encoding?.field === 'string' ? encoding.field : undefined;
  const isBinned = Boolean(encoding?.bin);
  const edges = readEdges();
  function readEdges(): readonly number[] {
    if (isBinned && field !== undefined) {
      return findBinEdges(view, field);
    }
    return [];
  }
  const first = edges[0];
  const last = edges.at(-1);
  if (first === undefined || last === undefined || first === last) {
    return {channel, kind: 'number', title, extent};
  }
  return {channel, kind: 'number', title, extent: [first, last], bins: {edges, closed: 'start'}};
}

function computeMissingAxis(spec: Readonly<Record<string, unknown>>, channel: 'x' | 'y' | 'color'): string {
  const layers = Array.isArray(spec.layer) ? spec.layer : [];
  const mark = [spec, ...layers]
    .map(node => {
      if (checkIsRecord(node)) {
        return node.mark;
      }
      return undefined;
    })
    .find(value => value !== undefined);
  const markType = checkIsRecord(mark) ? mark.type : mark;
  const missing = channel === 'color' ? 'legend' : `${channel} axis`;
  if (markType === 'arc' || markType === 'geoshape') {
    const marks = markType === 'arc' ? 'slices' : 'shapes';
    return `A Vega-Lite ${markType} chart has no ${missing} to pick along. It picks its ${marks}: pick: 'point' for one, or pick: 'points' for several.`;
  }
  return `This Vega-Lite chart has no ${missing} to pick along.`;
}

/**
 * A binned field's edges, low to high, from the bars Vega drew: Vega-Lite names a bar's ends
 * `bin_…_field` and `bin_…_field_end`.
 * @sideEffect Reads the Vega view's scene graph.
 */
function findBinEdges(view: VegaView, field: string): readonly number[] {
  const edges = new Set<number>();
  const visit = (node: SceneNode): void => {
    const datum = node.datum;
    const start = findStart();
    function findStart(): string | undefined {
      if (datum === undefined) {
        return undefined;
      }
      return Object.keys(datum).find(
        key => key.startsWith('bin_') && key.endsWith(`_${field}`) && `${key}_end` in datum
      );
    }
    if (datum !== undefined && start !== undefined) {
      edges.add(toNumber(datum[start]));
      edges.add(toNumber(datum[`${start}_end`]));
    }
    for (const item of node.items ?? []) {
      visit(item);
    }
  };
  visit(view.scenegraph().root as SceneNode);
  return [...edges].toSorted((first, second) => first - second);
}

/**
 * The scale a channel draws with. A single or layered chart names it after the channel. A
 * concatenated one prefixes it per view, so the first view's is taken.
 */
function findScaleName(names: readonly string[], channel: ChartPickChannel): string | undefined {
  return names.find(name => name === channel) ?? names.find(name => name.endsWith(`_${channel}`));
}

function collectScaleNames(node: unknown): readonly string[] {
  if (!checkIsRecord(node)) {
    return [];
  }
  const scales = node.scales;
  const childMarks = node.marks;
  const own = readOwn();
  function readOwn(): readonly string[] {
    if (!Array.isArray(scales)) {
      return [];
    }
    return scales.flatMap(scale => {
      if (checkIsRecord(scale) && typeof scale.name === 'string') {
        return [scale.name];
      }
      return [];
    });
  }
  const marks = readMarks();
  function readMarks(): readonly string[] {
    if (!Array.isArray(childMarks)) {
      return [];
    }
    return childMarks.flatMap(collectScaleNames);
  }
  return [...own, ...marks];
}

/** The title Vega-Lite gave the axis or legend drawn from a scale, such as "Sum of amount". */
function findGuideTitle(node: unknown, scaleName: string): string | undefined {
  if (!checkIsRecord(node)) {
    return undefined;
  }
  for (const key of ['axes', 'legends'] as const) {
    const guides = node[key];
    if (!Array.isArray(guides)) {
      continue;
    }
    for (const guide of guides) {
      if (!checkIsRecord(guide)) {
        continue;
      }
      const usesScale = Object.values(guide).includes(scaleName);
      const title = readTitle(guide.title);
      if (usesScale && title !== undefined) {
        return title;
      }
    }
  }
  if (!Array.isArray(node.marks)) {
    return undefined;
  }
  return node.marks.map(mark => findGuideTitle(mark, scaleName)).find(title => title !== undefined);
}

function readTitle(title: unknown): string | undefined {
  if (typeof title === 'string' && title.trim() !== '') {
    return title;
  }
  if (Array.isArray(title) && title.every(line => typeof line === 'string')) {
    return title.join(' ');
  }
  return undefined;
}

function checkIsRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
