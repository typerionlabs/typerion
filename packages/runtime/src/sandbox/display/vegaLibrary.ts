/*
 * vega-embed, with the Vega and Vega-Lite it draws with, loaded the first time a frame shows a Vega-Lite
 * chart. Each is pinned to an exact release and its file's hash, so the whole closure is the one we
 * vouched for. Their UMD builds define globals, and vega-embed's reads Vega's and Vega-Lite's.
 */

import {loadPinnedScripts} from '#/sandbox/display/pinnedScripts.ts';
import type {PinnedFile} from '#/sandbox/pinnedFiles.ts';
import {CHART_LIBRARY_ORIGIN} from '#/sandboxConfig.ts';

/*
 * Types.
 */

/** What this frame reads of a drawn Vega view. */
export type VegaView = {
  readonly scenegraph: () => {readonly root: unknown};
  readonly origin: () => readonly [number, number];
};

export type VegaEmbedOptions = {
  /**
   * Vega parses expressions to a syntax tree and vega-embed's own interpreter runs them, rather than
   * compiling each to a function.
   */
  readonly ast: true;
  readonly actions: boolean;
  readonly renderer: 'svg' | 'none';
  /** Changes the Vega spec Vega-Lite compiles, before Vega draws it. */
  readonly patch: (spec: Record<string, unknown>) => Record<string, unknown>;
  readonly theme?: 'dark';
  /** Native finalization clears the tooltip with a null event. */
  readonly tooltip: (handler: unknown, event: MouseEvent | null, item: unknown, value: unknown) => void;
  readonly config: Record<string, unknown>;
  readonly viewClass?: new (runtime: unknown, options: unknown) => VegaView & {finalize(): void};
  readonly loader?: {
    readonly load: (uri: string) => Promise<string>;
    readonly sanitize: (uri: string) => Promise<{readonly href: string}>;
  };
};

export type VegaEmbed = (
  element: HTMLElement,
  spec: Record<string, unknown>,
  options: VegaEmbedOptions
) => Promise<{readonly view: VegaView; readonly finalize: () => void}>;

export type VegaViewClass = new (runtime: unknown, options: unknown) => VegaView & {finalize(): void};

export type VegaLiteCompiler = {
  readonly compile: (
    spec: unknown,
    options: {readonly config: unknown}
  ) => {readonly spec: Record<string, unknown>};
};

type VegaGlobals = {
  readonly vega?: {
    readonly expressionFunction: (name: string, fn: (value: unknown) => unknown) => void;
    readonly View: VegaViewClass;
  };
  readonly vegaLite?: VegaLiteCompiler;
  readonly vegaEmbed?: VegaEmbed;
};

/*
 * Constants.
 */

/**
 * In the order they run, each after the ones it reads. Updating one means its new file's SHA-256, as
 * `openssl dgst -sha256 -binary <file> | base64` prints it.
 */
const VEGA_SCRIPTS: readonly PinnedFile[] = [
  {
    url: `${CHART_LIBRARY_ORIGIN}/npm/vega@6.4.0/build/vega.min.js`,
    sha256: 'j2o1h8+NT0LH4IEg4+sF0GfnRtVU450tz1KswL1boo8='
  },
  {
    url: `${CHART_LIBRARY_ORIGIN}/npm/vega-lite@6.5.0/build/vega-lite.min.js`,
    sha256: 'g+IV6E4wjuhoj6ZQO6Dxz4o8BcDWHfKEGguSv4aAngA='
  },
  {
    url: `${CHART_LIBRARY_ORIGIN}/npm/vega-embed@7.3.0/build/vega-embed.min.js`,
    sha256: 'sUVcq6L7GnL7RgJboLoTFuLbx/DdQKP2BAFyv5wIupE='
  }
];

/** The Vega expression function a tooltip formats its numbers with, which leaves them numbers. */
export const HOVER_NUMBER_FORMAT = 'typerionHoverNumber';

/** How many significant digits a tooltip's number keeps before the hover rounds it. */
const SIGNIFICANT_DIGITS = 12;

const loaded: {embed: Promise<VegaEmbed> | undefined} = {embed: undefined};

/**
 * Loads once per frame. A load that failed stays failed, since the frame's document keeps whatever
 * scripts ran, and only a fresh frame tries again.
 * @sideEffect Runs the pinned scripts, and registers the hover's number format with Vega.
 */
export function loadVegaEmbed(): Promise<VegaEmbed> {
  loaded.embed ??= loadPinnedScripts(VEGA_SCRIPTS).then(() => {
    const {vega, vegaEmbed} = globalThis as VegaGlobals;
    if (vega === undefined || vegaEmbed === undefined) {
      throw new Error("Vega's scripts ran but defined no `vega` or `vegaEmbed`.");
    }
    // A tooltip's numbers reach the hover as numbers, which rounds each field by its numbers' spread. A
    // bin's ends are joined as text, so they are trimmed of a double's noise here.
    vega.expressionFunction(HOVER_NUMBER_FORMAT, value =>
      typeof value === 'number' ? Number(value.toPrecision(SIGNIFICANT_DIGITS)) : value
    );
    return vegaEmbed;
  });
  return loaded.embed;
}

/** @sideEffect Reads the loaded library global. */
export function readVegaLite(): VegaLiteCompiler {
  const {vegaLite} = globalThis as VegaGlobals;
  if (vegaLite === undefined) {
    throw new Error("Vega-Lite's script did not define `vegaLite`.");
  }
  return vegaLite;
}

/** @sideEffect Reads the loaded library global. */
export function readVegaViewClass(): VegaViewClass {
  const {vega} = globalThis as VegaGlobals;
  if (vega === undefined) {
    throw new Error("Vega's script did not define `vega`.");
  }
  return vega.View;
}
