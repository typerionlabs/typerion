import {createLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {loadPinnedScripts} from '#/sandbox/display/pinnedScripts.ts';
import type {PlotlyRelayout} from '#/sandbox/display/plotlyGestures.ts';
import type {PlottedElement, PlotlyRestyle} from '#/sandbox/display/plotlyPicking.ts';
import {CHART_LIBRARY_ORIGIN} from '#/sandboxConfig.ts';

/*
 * Types.
 */

type Bundle = 'basic' | 'finance' | 'cartesian' | 'gl2d' | 'gl3d' | 'full';

export type PlotlyLibrary = {
  readonly version: string;
  readonly react: (
    plot: HTMLElement,
    data: readonly unknown[],
    layout: Readonly<Record<string, unknown>>,
    config: Readonly<Record<string, unknown>>
  ) => Promise<PlottedElement>;
  readonly relayout: PlotlyRelayout;
  readonly restyle: PlotlyRestyle;
  readonly purge: (plot: HTMLElement) => void;
};

/*
 * Constants.
 */

const PINNED_HASHES = {
  '4.1.1': {
    basic: 'mXhOOr+wexQqFeUhpDnm2a3c6ts/eVU/0kxyd08GSbo=',
    finance: 'CWwRyrXkMCLxWgWj49bWDT6Ltbc73ILFBvqBs/tZqGs=',
    cartesian: 'eVQhUIVaUsVnJg4xNwldvit0Tm1wKlyr5n2iRpQvuno=',
    gl2d: 'PbH4ylyQYma9arLu7vnjweP0XFhEUpZXw1Jewq18d+Q=',
    gl3d: 'qrBNzZwQOpKxhyP4yDdxL+gg8yXQvNJCHkFegSSnW58=',
    full: 'O24V1F27f8pb0glCkelh3cVHLNiHAJ5gCaVtq2aNch8='
  },
  '2.25.2': {
    basic: '9hO7nK7d11gKQ0DOgJmDbZmwehsFSef/hJdLIQGvsUo=',
    finance: 'GMf1/tc92jo/tKCS9t3uJl2F/aUHFHrfnhFihdU8fF4=',
    cartesian: 'tgtuIqoC/NLNI+NYFbvZMiY98bkV6nZ8UfvQYYx1k74=',
    gl2d: '+IgPBRprAwv/iqqC9oiY+62USH9fGJNTcZxUzVLEmw8=',
    gl3d: 'XT53ftkoZEiStyzndTdtUlpke0wo0PNYHs3zKneo8NM=',
    full: 'Dm2+FDZjRKMMxITKiX3AfM2hKpAAqpbuH4FUPpFMw6M='
  }
} as const satisfies Readonly<Record<string, Readonly<Record<Bundle, string>>>>;

const BUNDLES: readonly (readonly [Bundle, Readonly<Record<string, true>>])[] = [
  ['basic', {scatter: true, bar: true, pie: true}],
  [
    'finance',
    {
      scatter: true,
      bar: true,
      histogram: true,
      pie: true,
      funnel: true,
      funnelarea: true,
      waterfall: true,
      indicator: true,
      ohlc: true,
      candlestick: true
    }
  ],
  [
    'cartesian',
    {
      scatter: true,
      bar: true,
      pie: true,
      box: true,
      heatmap: true,
      histogram: true,
      histogram2d: true,
      histogram2dcontour: true,
      contour: true,
      scatterternary: true,
      violin: true,
      image: true
    }
  ],
  ['gl2d', {scatter: true, scattergl: true, splom: true, parcoords: true}],
  [
    'gl3d',
    {
      scatter: true,
      scatter3d: true,
      surface: true,
      isosurface: true,
      volume: true,
      mesh3d: true,
      cone: true,
      streamtube: true
    }
  ]
];

const DEFAULT_TRACE = 'scatter';

const loaded: Partial<Record<keyof typeof PINNED_HASHES, Partial<Record<Bundle, Promise<PlotlyLibrary>>>>> =
  {};

/*
 * Helpers.
 */

/**
 * The smallest pinned bundle that covers the figure, once per release and bundle in this frame.
 * Failed loads stay failed until the frame is replaced.
 * @sideEffect Fetches checked scripts and runs them as classic blob scripts.
 */
export function loadPlotly(traces: readonly unknown[], version: string): Promise<PlotlyLibrary> {
  if (!Object.hasOwn(PINNED_HASHES, version)) {
    throw createLoadFailure(
      `Plotly.js ${version} is not supported. Use a Plotly package with Plotly.js ${Object.keys(PINNED_HASHES).join(' or ')}.`
    );
  }
  const release = version as keyof typeof PINNED_HASHES;
  const bundle = computeBundle(traces);
  const libraries = (loaded[release] ??= {});
  libraries[bundle] ??= loadBundle(release, bundle);
  return libraries[bundle];
}

function computeBundle(traces: readonly unknown[]): Bundle {
  for (const [bundle, types] of BUNDLES) {
    if (traces.every(trace => types[readTraceType(trace)] === true)) {
      return bundle;
    }
  }
  return 'full';
}

function readTraceType(trace: unknown): string {
  if (typeof trace !== 'object' || trace === null) {
    return DEFAULT_TRACE;
  }
  const type: unknown = Reflect.get(trace, 'type');
  return typeof type === 'string' ? type : DEFAULT_TRACE;
}

/** @sideEffect Runs the real pinned bundle and captures its own native namespace. */
async function loadBundle(version: keyof typeof PINNED_HASHES, bundle: Bundle): Promise<PlotlyLibrary> {
  const packageName = bundle === 'full' ? 'plotly.js-dist-min' : `plotly.js-${bundle}-dist-min`;
  const file = bundle === 'full' ? 'plotly.min.js' : `plotly-${bundle}.min.js`;
  await loadPinnedScripts([
    {
      url: `${CHART_LIBRARY_ORIGIN}/npm/${packageName}@${version}/${file}`,
      sha256: PINNED_HASHES[version][bundle]
    }
  ]);
  const {Plotly: library} = globalThis as typeof globalThis & {readonly Plotly?: PlotlyLibrary};
  if (
    library?.version !== version ||
    typeof library.react !== 'function' ||
    typeof library.purge !== 'function'
  ) {
    throw createLoadFailure(`Plotly.js ${version}'s script did not define its native library.`);
  }
  return library;
}
