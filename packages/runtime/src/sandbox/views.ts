/*
 * Each view cell renders in its own frame, which the runtime finds by name through the shared parent.
 * The cell's code still runs in the runtime's realm.
 */

import {PALETTE} from '@typerionlabs/ui/palette';

import {computeViewFrameName} from '#/frames.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {FrameTheme, ViewShell} from '#/schemas/messages.ts';
import {FIGURE_PADDING} from '#/schemas/recordedAssets.ts';
import {CATEGORY_COLORS, INK_COLORS, INK_NAMES, MORE_CONTRAST_INK_COLORS} from '#/theme.ts';
import type {InkName} from '#/theme.ts';

/*
 * Types.
 */

export type MountedView = {
  readonly window: ViewWindow;
  readonly document: Document;
  readonly element: HTMLElement;
};

export type ViewWindow = Window & typeof globalThis;

/** The frame's own realm installs listeners that belong to its current document. */
type FramePage = {
  readonly observeSize: (appOrigin: string, channel: string) => void;
  readonly forwardShortcuts: (appOrigin: string, channel: string) => void;
};

/*
 * Constants.
 */

/** TanStack Charts reads `--ts-chart-1` to `--ts-chart-6`. */
const TANSTACK_SERIES_COLORS = 6;

const VIEW_FRAME_TIMEOUT_MS = 5000;

const VIEW_FRAME_POLL_MS = 50;

/** What the view page's own script gives the runtime, by a key no cell name can take. */
const VIEW_PAGE_KEY = Symbol.for('typerion.view');

/**
 * The ink that stands back, which forced colors give the system's own neutral, as they give axes and
 * grids, since a palette's grey can sit as close to its text as to its other inks.
 */
const NEUTRAL_INK: InkName = 'grey';

/** Before the forced colors rules, so a forced palette, which reports more contrast too, keeps its inks. */
const MORE_CONTRAST_CSS = `@media (prefers-contrast: more) { :root { ${computeInkDeclarations(MORE_CONTRAST_INK_COLORS)} } }`;

/**
 * Under forced colors the paper, the text and inked words take the reader's system colors. A graphic
 * mark keeps its ink, since ink is what tells series apart. The ink set follows
 * `prefers-color-scheme`, which reports the forced palette's lightness, because the page's theme no
 * longer says what the paper is.
 */
const FORCED_COLORS_CSS = `@media (forced-colors: active) { :root { --paper: Canvas; ${computeForcedInkValues('light')} } :where(svg [data-ink], svg[data-ink]) { forced-color-adjust: none; } }
@media (forced-colors: active) and (prefers-color-scheme: dark) { :root { ${computeForcedInkValues('dark')} } }`;

/**
 * An SVG shape paints with its fill and stroke, not its `color`, so an inked one takes its ink as both,
 * where its markup doesn't set its own: a fill unless it names one, and a stroke where it draws one.
 */
const SVG_INK_CSS = `:where(svg[data-ink]:not([fill]), svg [data-ink]:not([fill])) { fill: currentColor; }
:where(svg[data-ink][stroke]:not([stroke='none']), svg [data-ink][stroke]:not([stroke='none'])) { stroke: currentColor; }`;

/**
 * Defaults beneath the cell's stylesheet. Authorable rules sit under `:where()` so the cell's own rules
 * win on specificity. Plot sets its background under `:where()` too, later, so this names Plot's
 * classes instead.
 */
export const VIEW_CSS = `:root { color-scheme: light dark; ${computePaperDeclaration()} ${computeInkDeclarations(INK_COLORS)} ${computeChartColorDeclarations()} }
${MORE_CONTRAST_CSS}
${FORCED_COLORS_CSS}
body { margin: 0; padding: ${FIGURE_PADDING}px; font-family: system-ui, sans-serif; color: CanvasText; }
${INK_NAMES.map(name => `:where([data-ink='${name}']) { color: var(${computeInkProperty(name)}); }`).join('\n')}
${SVG_INK_CSS}
:where(canvas[data-view]) { display: block; width: 100%; height: auto; margin-inline: auto; }
[class^='plot-'] { --plot-background: var(--paper); }`;

/*
 * Helpers.
 */

export function computeInkProperty(name: InkName): string {
  return `--ink-${name}`;
}

/**
 * Rewriting the whole document each run drops the last run's DOM and listeners. `document.write` is the
 * one API that replaces a document while keeping its window.
 * @sideEffect Replaces the view frame's document.
 * @throws When the cell's view frame isn't on the page within a few seconds.
 */
export async function mountView(
  cellName: string,
  shell: ViewShell,
  appOrigin: string,
  readTheme: () => FrameTheme
): Promise<MountedView> {
  const viewWindow = await waitForViewWindow(cellName);
  const viewDocument = viewWindow.document;
  viewDocument.open();
  viewDocument.write(computeShellDocument(shell));
  viewDocument.close();
  connectViewPage(viewWindow, appOrigin);
  // Lets a screen reader user tell which view this is.
  viewDocument.title = `View of cell ${cellName}`;
  // Read once the frame is here, since the page's theme may have changed while it loaded.
  applyViewTheme(viewDocument, readTheme());
  return {
    window: viewWindow,
    document: viewDocument,
    element: viewDocument.querySelector<HTMLElement>('[data-view]') ?? viewDocument.body
  };
}

/**
 * Without this the frame follows the system's scheme and ignores the page's toggle, so its `CanvasText`
 * could be the other theme's and the browser would paint an opaque backdrop.
 * @sideEffect Writes the view document's root style.
 */
export function applyViewTheme(viewDocument: Document, theme: FrameTheme): void {
  viewDocument.documentElement.style.colorScheme = theme;
}

/**
 * The frame's own realm reports sizes and keys, so the host can verify their source window.
 * Replacing a view document removes its listeners, so each new shell reconnects them.
 * @sideEffect Starts the frame's app bridge.
 */
function connectViewPage(frameWindow: ViewWindow, appOrigin: string): void {
  const page = (frameWindow as unknown as Record<symbol, FramePage | undefined>)[VIEW_PAGE_KEY];
  if (page === undefined) {
    throw new Error("The frame isn't Typerion's frame page, so it can't report sizes or shortcuts.");
  }
  page.observeSize(appOrigin, RUNTIME_CHANNEL);
  page.forwardShortcuts(appOrigin, RUNTIME_CHANNEL);
}

function computeChartColorDeclarations(): string {
  return CATEGORY_COLORS.slice(0, TANSTACK_SERIES_COLORS)
    .map((color, index) => `--ts-chart-${index + 1}: ${color};`)
    .join(' ');
}

function computeForcedInkValues(scheme: FrameTheme): string {
  return INK_NAMES.map(name => {
    const value = name === NEUTRAL_INK ? 'GrayText' : INK_COLORS[name][scheme];
    return `${computeInkProperty(name)}: ${value};`;
  }).join(' ');
}

function computePaperDeclaration(): string {
  return `--paper: light-dark(${PALETTE.light.page}, ${PALETTE.dark.page});`;
}

/** `light-dark()` pairs, so a `color` set from one resolves for the view's color scheme. */
function computeInkDeclarations(inks: typeof INK_COLORS): string {
  return INK_NAMES.map(name => {
    const {light, dark} = inks[name];
    return `${computeInkProperty(name)}: light-dark(${light}, ${dark});`;
  }).join(' ');
}

/**
 * A view frame shares the sandbox origin, so its document is readable once found.
 * @sideEffect Polls until the frame has loaded.
 * @throws When it never appears.
 */
async function waitForViewWindow(cellName: string): Promise<ViewWindow> {
  const deadline = performance.now() + VIEW_FRAME_TIMEOUT_MS;
  const frameName = computeViewFrameName(cellName);
  while (performance.now() < deadline) {
    const candidate = readNamedFrame(frameName);
    if (candidate !== undefined) {
      return candidate;
    }
    await new Promise(resolve => setTimeout(resolve, VIEW_FRAME_POLL_MS));
  }
  throw new Error(`The view for cell:${cellName} isn't on the page.`);
}

function readNamedFrame(frameName: string): ViewWindow | undefined {
  try {
    const candidate = (window.parent as unknown as Readonly<Record<string, ViewWindow | undefined>>)[
      frameName
    ];
    if (candidate === undefined || candidate === window) {
      return undefined;
    }
    // Reading `document` throws until the frame is on the sandbox origin.
    return candidate.document.readyState === 'complete' ? candidate : undefined;
  } catch {
    return undefined;
  }
}

function computeShellDocument(shell: ViewShell): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>${VIEW_CSS}</style>
<style>${shell.css}</style>
</head>
<body>${shell.html}</body>
</html>`;
}
