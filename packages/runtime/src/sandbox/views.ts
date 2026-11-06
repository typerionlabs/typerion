/*
 * Each view cell renders in its own frame, which the runtime finds by name through the shared parent.
 * The cell's code still runs in the runtime's realm.
 */

import {PALETTE} from '@typerionlabs/ui/palette';

import {computeViewFrameName} from '#/frames.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {FrameTheme, ViewShell} from '#/schemas/messages.ts';
import {CATEGORY_COLORS, INK_COLORS, INK_NAMES} from '#/theme.ts';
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

/*
 * Constants.
 */

/** TanStack Charts reads `--ts-chart-1` to `--ts-chart-6`. */
const TANSTACK_SERIES_COLORS = 6;

const VIEW_FRAME_TIMEOUT_MS = 5000;

const VIEW_FRAME_POLL_MS = 50;

/**
 * The ink that stands back, which forced colors give the system's own neutral, as they give axes and
 * grids, since a palette's grey can sit as close to its text as to its other inks.
 */
const NEUTRAL_INK: InkName = 'grey';

/**
 * Under forced colors the paper, the text and inked words take the reader's system colors. A graphic
 * mark keeps its ink, since ink is what tells series apart. The ink set follows
 * `prefers-color-scheme`, which reports the forced palette's lightness, because the page's theme no
 * longer says what the paper is.
 */
const FORCED_COLORS_CSS = `@media (forced-colors: active) { :root { --paper: Canvas; ${computeForcedInkValues('light')} } :where(svg [data-ink], svg[data-ink]) { forced-color-adjust: none; } }
@media (forced-colors: active) and (prefers-color-scheme: dark) { :root { ${computeForcedInkValues('dark')} } }`;

/**
 * Defaults beneath the cell's stylesheet. Authorable rules sit under `:where()` so the cell's own rules
 * win on specificity. Plot sets its background under `:where()` too, later, so this names Plot's
 * classes instead.
 */
export const VIEW_CSS = `:root { color-scheme: light dark; ${computeInkDeclarations()} ${computeChartColorDeclarations()} }
${FORCED_COLORS_CSS}
body { margin: 0; padding: 12px; font-family: system-ui, sans-serif; color: CanvasText; }
${INK_NAMES.map(name => `:where([data-ink='${name}']) { color: var(${computeInkProperty(name)}); }`).join('\n')}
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
  viewDocument.write(computeShellDocument(shell, appOrigin));
  viewDocument.close();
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

/** `light-dark()` pairs, so a `color` set from one resolves for the view's color scheme. */
function computeInkDeclarations(): string {
  const paper = `--paper: light-dark(${PALETTE.light.page}, ${PALETTE.dark.page});`;
  const inks = INK_NAMES.map(name => {
    const {light, dark} = INK_COLORS[name];
    return `${computeInkProperty(name)}: light-dark(${light}, ${dark});`;
  });
  return [paper, ...inks].join(' ');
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

/**
 * The size reporter posts straight to the app, so sizing never waits on the runtime frame. It measures
 * the root element's box because `scrollHeight` never drops below the frame's own height.
 */
function computeShellDocument(shell: ViewShell, appOrigin: string): string {
  const sizeMessage = JSON.stringify({channel: RUNTIME_CHANNEL, type: 'view-size'});
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>${VIEW_CSS}</style>
<style>${shell.css}</style>
<script>
new ResizeObserver(() => {
  const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
  parent.postMessage({...${sizeMessage}, height}, ${JSON.stringify(appOrigin)});
}).observe(document.documentElement);
</script>
</head>
<body>${shell.html}</body>
</html>`;
}
