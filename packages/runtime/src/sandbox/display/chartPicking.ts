/*
 * Picking on a chart in its display frame: a drag across the plot picks a range, or the categories it
 * covers, a click picks one category, and on a Vega chart a click on the legend picks one of its
 * entries. On a touch screen a drag scrolls the page, as it does everywhere else, and a brush starts
 * with a press held still, as selecting text does. The frame only draws and reports. The page holds
 * the pick. Vega maps the pointer through its own scales. Small multiples pick in whichever panel a
 * drag starts in and draw the pick in every panel that shares its axes. A binned axis takes whole bins.
 */

import {PALETTE} from '@typerionlabs/ui/palette';

import {checkIsSamePick, clampPick, computeBinRange} from '#/lib/chartPick.ts';
import {CHART_FOCUS_CSS, checkIsFrameShortcut} from '#/sandbox/display/chartHover.ts';
import {
  readVegaEncoding,
  toVegaCategory as toCategory,
  toVegaNumber as toNumber
} from '#/sandbox/display/vegaEncoding.ts';
import type {
  ChartBins,
  ChartCategory,
  ChartPickChannel,
  ChartPickPart,
  DisplayPick
} from '#/schemas/chartPicks.ts';

export type SeriesDragExtent = 'across' | 'box';

/*
 * Types.
 */

export type VegaScale = {
  (value: unknown): number;
  readonly type: string;
  readonly domain: () => readonly unknown[];
  readonly invert?: (at: number) => unknown;
  readonly bandwidth?: () => number;
  readonly step?: () => number;
};

export type SceneItem = {
  readonly datum?: Readonly<Record<string, unknown>>;
  readonly mark?: {readonly role?: string};
};

/** What this file reads of Vega's scene graph: marks hold items, and a group item holds marks. */
type SceneNode = {
  readonly marktype?: string;
  readonly name?: string;
  readonly items?: readonly SceneNode[];
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly datum?: Readonly<Record<string, unknown>>;
};

/** What this file uses of a Vega view. */
export type VegaPickView = {
  readonly scale: (name: string) => VegaScale | undefined;
  readonly origin: () => readonly [number, number];
  readonly padding: () => {readonly left?: number; readonly top?: number};
  readonly width: () => number;
  readonly height: () => number;
  readonly addEventListener: (type: 'click', handler: (event: Event, item: SceneItem | null) => void) => void;
  readonly removeEventListener: (
    type: 'click',
    handler: (event: Event, item: SceneItem | null) => void
  ) => void;
  readonly scenegraph: () => {readonly root: unknown};
};

export type Interval = readonly [number, number];

export type Band = {readonly category: ChartCategory; readonly start: number; readonly end: number};

/**
 * An axis as picking sees it, in pixels from the plot's own left or top edge. A binned axis carries its
 * bins, in its data's units.
 */
export type AxisMap =
  | {
      readonly kind: 'continuous';
      readonly toPixel: (value: number) => number;
      readonly fromPixel: (at: number) => number;
      readonly bins?: ChartBins;
    }
  | {readonly kind: 'bands'; readonly bands: readonly Band[]};

/** One plot a reader picks in: where it is on screen, and its axes. */
export type PickPanel = {readonly box: DOMRect; readonly axis: (channel: 'x' | 'y') => AxisMap | undefined};

/**
 * A chart as picking sees it: its plots, the first first and each sharing its picked axes, and for
 * Vega, its legend.
 */
export type PickSurface = {
  readonly panels: () => readonly PickPanel[];
  readonly legend: {
    readonly categories: () => readonly ChartCategory[];
    /** The elements each legend entry is drawn with, including repeated categories. */
    readonly entries: () => readonly (readonly Element[])[];
    readonly paint: (part: ChartPickPart) => void;
    /** Listens for clicks on the legend, until `signal` aborts, as the picking that asked is disposed. */
    readonly listen: (
      onClick: (category: ChartCategory | undefined, mode: 'add' | 'replace' | 'toggle') => void,
      signal: AbortSignal
    ) => void;
    /** How a drag across the chart's marks picks their series, for a legend that can read its marks. */
    readonly drag:
      | {
          readonly extent: () => SeriesDragExtent;
          /**
           * The categories of the marks a box on screen crosses, as a drag across violins picks their kinds.
           */
          readonly crossed: (box: DOMRect) => readonly ChartCategory[];
        }
      | undefined;
  };
};

/** Where the mark the keyboard is on lies, on screen. */
export type StepAt = {readonly x: number; readonly y: number};

type Gesture = {
  readonly pointerId: number;
  /** The panel the gesture started in, which it picks along. */
  readonly panel: number;
  readonly startX: number;
  readonly startY: number;
  readonly isAdding: boolean;
  isBrushing: boolean;
  endX: number;
  endY: number;
  pressTimer: ReturnType<typeof setTimeout> | undefined;
};

export type ChartPicking = {
  /** Draws a pick the page holds. */
  readonly show: (pick: readonly ChartPickPart[]) => void;
  readonly dispose: () => void;
};

/*
 * Constants.
 */

/** How long a finger rests before a drag brushes rather than scrolls, as a press selects text. */
export const LONG_PRESS_MS = 400;

/** A finger that moves this far, in CSS pixels, before the press settles is scrolling. */
export const PRESS_SLOP = 10;

/** A pointer that moves less than this between press and release clicked rather than dragged. */
const CLICK_SLOP = 3;

/** Vega's scale types that hold categories rather than a continuous extent. */
const CATEGORY_SCALES: ReadonlySet<string> = new Set(['band', 'point', 'ordinal']);

/** How far a Vega bar's edge may sit from its bin's edge, in pixels: Vega-Lite spaces bins a pixel apart. */
const BIN_SLOP = 2;

/** How near, in CSS pixels, a click must fall to a legend entry to pick it. */
const LEGEND_SLOP = 6;

/** How faint an unpicked series and its legend entry are drawn. */
export const UNPICKED_OPACITY = 0.35;

const PICK_CSS = `
[data-pick-layer] { position: absolute; inset: 0; pointer-events: none; }
[data-pick-box] {
  position: absolute; box-sizing: border-box;
  background: light-dark(color-mix(in srgb, ${PALETTE.light.accent} 14%, transparent), color-mix(in srgb, ${PALETTE.dark.accent} 18%, transparent));
  border: 1px solid light-dark(${PALETTE.light.accent}, ${PALETTE.dark.accent});
}
[data-pick-fill] { fill: light-dark(color-mix(in srgb, ${PALETTE.light.accent} 14%, transparent), color-mix(in srgb, ${PALETTE.dark.accent} 18%, transparent)); }
[data-pick-stroke] { fill: none; stroke: light-dark(${PALETTE.light.accent}, ${PALETTE.dark.accent}); stroke-width: 1px; }
[data-picking] { position: relative; -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }
${CHART_FOCUS_CSS}
[data-picking][data-brushing] { cursor: crosshair; }
@media (hover: hover) {
  [data-picking][data-over-legend]:not([data-brushing]) [data-legend-hovered] { text-decoration: underline; }
}
`;

/*
 * Helpers.
 */

/**
 * Selected categories keep their authored strength, and clearing restores their original paint.
 * @sideEffect Captures SVG opacity and updates it until the painter is restored.
 */
export function createCategoryPainter(categories: ReadonlyMap<SVGElement, ChartCategory>) {
  const authored = new Map<
    SVGElement,
    {category: ChartCategory; opacity: string; priority: string; strength: number}
  >();
  for (const [element, category] of categories) {
    authored.set(element, {
      category,
      opacity: element.style.opacity,
      priority: element.style.getPropertyPriority('opacity'),
      strength: Number(getComputedStyle(element).opacity)
    });
  }
  return {
    paint: (part: ChartPickPart): void => {
      const selected = part.kind === 'categories' ? new Set(part.categories.map(String)) : undefined;
      for (const [element, original] of authored) {
        if (selected === undefined || selected.has(String(original.category))) {
          element.style.setProperty('opacity', original.opacity, original.priority);
        } else {
          element.style.opacity = String(original.strength * UNPICKED_OPACITY);
        }
      }
    },
    restore: (): void => {
      for (const [element, original] of authored) {
        element.style.setProperty('opacity', original.opacity, original.priority);
      }
    }
  };
}

/**
 * Picking on a Vega chart through its own scales. `colorField` is the field its legend shows.
 * @sideEffect Adds a layer, a stylesheet and listeners until the returned controller is disposed.
 */
export function attachVegaPicking(
  root: HTMLElement,
  view: VegaPickView,
  pick: DisplayPick | Omit<DisplayPick, 'bindingId'>,
  colorField: string | undefined,
  onPick: (pick: readonly ChartPickPart[]) => void,
  readStepped: () => StepAt | undefined
): ChartPicking {
  const painting = computeVegaPaint(root, colorField);
  const surface: PickSurface = {
    panels: () => {
      // The page shrinks a chart wider than its frame, and Vega's scales count the chart's own pixels.
      const svg = root.querySelector('svg');
      const zoom = readZoom();
      function readZoom(): number {
        if (svg === null) {
          return 1;
        }
        return svg.getBoundingClientRect().width / (svg.width.baseVal.value || 1);
      }
      return findVegaPanels(root, view, zoom).map(panel => ({
        box: panel.box,
        axis: channel => {
          const scale = readScale(view, `${panel.scalePrefix}${channel}`);
          if (scale === undefined) {
            return undefined;
          }
          const axis = scaleAxisMap(computeVegaAxisMap(scale), zoom);
          if (axis.kind !== 'continuous') {
            return axis;
          }
          const edges = findVegaBins(view, scale, channel);
          if (edges === undefined) {
            return axis;
          }
          // Vega-Lite counts a value on an edge in the bin it starts.
          return {...axis, bins: {edges, closed: 'start'}};
        }
      }));
    },
    legend: {
      categories: () => {
        const axis = pick.axes.find(axis => axis.channel === 'color');
        return axis?.kind === 'category' ? axis.categories : [];
      },
      entries: () => readVegaLegendEntries(root),
      paint: painting.paint,
      listen: (onClick, signal) => {
        // A drag ends in a click too, on whatever holds both its ends, which picks nothing of its own.
        const press = {x: 0, y: 0};
        root.addEventListener(
          'pointerdown',
          event => {
            [press.x, press.y] = [event.clientX, event.clientY];
          },
          {capture: true, signal}
        );
        // A legend entry is found by where the click fell, since Vega's legends take no pointer of
        // their own. A mark says its category through its datum.
        root.addEventListener(
          'click',
          event => {
            const entries = readVegaLegendEntries(root);
            const entry = findLegendEntry(entries, event.clientX, event.clientY);
            if (entry === undefined || !checkIsClick(event.clientX - press.x, event.clientY - press.y)) {
              return;
            }
            const category = readLegendCategory(entries[entry]!);
            if (category === undefined) {
              return;
            }
            onClick(category, 'toggle');
          },
          {signal}
        );
        const handleClick = (event: Event, item: SceneItem | null): void => {
          const mouse = event as MouseEvent;
          const isClick = checkIsClick(mouse.clientX - press.x, mouse.clientY - press.y);
          if (
            isClick &&
            findLegendEntry(readVegaLegendEntries(root), mouse.clientX, mouse.clientY) === undefined
          ) {
            const mode = mouse.shiftKey ? 'add' : 'replace';
            onClick(readClickedCategory(item, colorField), mode);
          }
        };
        view.addEventListener('click', handleClick);
        signal.addEventListener('abort', () => view.removeEventListener('click', handleClick), {once: true});
      },
      drag: {
        extent: () => {
          if (checkHasVegaViolins(root)) {
            return 'across';
          }
          return 'box';
        },
        crossed: box => findCrossedCategories(root, colorField, box)
      }
    }
  };
  const picking = attachPicking(root, surface, pick, onPick, readStepped);
  return {
    show: picking.show,
    dispose: () => {
      picking.dispose();
      painting.restore();
    }
  };
}

/**
 * Lets a reader pick on the chart in `root`, along `pick`'s channels, and calls `onPick` with each pick
 * once its gesture ends.
 * @sideEffect Adds a layer, a stylesheet and listeners to the frame. `dispose` removes them.
 */
export function attachPicking(
  root: HTMLElement,
  surface: PickSurface,
  pick: DisplayPick | Omit<DisplayPick, 'bindingId'>,
  onPick: (pick: readonly ChartPickPart[]) => void,
  readStepped: () => StepAt | undefined
): ChartPicking {
  const hasLiveBinding = 'bindingId' in pick;
  const tabIndex = root.getAttribute('tabindex');
  root.tabIndex = 0;
  const style = document.createElement('style');
  style.textContent = PICK_CSS;
  document.head.append(style);
  const layer = document.createElement('div');
  layer.setAttribute('data-pick-layer', '');
  root.setAttribute('data-picking', '');
  root.append(layer);
  const axisChannels = pick.channels.filter(
    (channel): channel is 'x' | 'y' => channel === 'x' || channel === 'y'
  );
  // A pick of a legend's categories drags from a plot panel, taking the marks it crosses: a box that may
  // run past the panel across the chart, or a band the panel's height, across marks that stand that tall.
  const seriesDrag =
    axisChannels.length === 0 && pick.channels.includes('color') ? surface.legend.drag : undefined;
  // Read as each drag starts, since a chart's marks are drawn after its picking is attached.
  const brushChannels = (): readonly ('x' | 'y')[] =>
    computeBrushChannels(axisChannels, seriesDrag?.extent());
  const brushBox = (panel: number): DOMRect | undefined => {
    const extent = seriesDrag?.extent();
    if (extent === 'box') {
      return root.getBoundingClientRect();
    }
    // A band runs across every panel, as each of a Vega chart's violins can stand in its own.
    if (extent === 'across') {
      return computeUnion(surface.panels().map(({box}) => box));
    }
    return surface.panels()[panel]?.box;
  };
  // The pick as last drawn, so a gesture can add to it and an echo of it draws nothing new.
  const state: {pick: readonly ChartPickPart[]; gesture: Gesture | undefined} = {
    pick: pick.channels.map((): ChartPickPart => ({kind: 'all'})),
    gesture: undefined
  };

  const draw = (next: readonly ChartPickPart[]): void => {
    state.pick = next;
    drawPick(layer, root, surface.panels(), pick.channels, next);
    const color = next[pick.channels.indexOf('color')];
    if (color !== undefined) {
      surface.legend.paint(color);
    }
  };

  const cancelGesture = (): void => {
    clearTimeout(state.gesture?.pressTimer);
    state.gesture = undefined;
    root.removeAttribute('data-brushing');
    draw(state.pick);
  };

  const redraw = {frame: undefined as number | undefined};
  const scheduleRedraw = (): void => {
    if (redraw.frame !== undefined) {
      return;
    }
    redraw.frame = requestAnimationFrame(() => {
      redraw.frame = undefined;
      if (state.gesture?.isBrushing !== true) {
        drawPick(layer, root, surface.panels(), pick.channels, state.pick);
      }
    });
  };
  const observer = new MutationObserver(scheduleRedraw);
  const svg = root.querySelector('svg');
  if (svg !== null) {
    observer.observe(svg, {attributes: true, childList: true, subtree: true});
  }
  const resize = new ResizeObserver(scheduleRedraw);
  resize.observe(root);

  const report = (computed: readonly ChartPickPart[]): void => {
    const next = clampPick(pick.axes, computed);
    if (checkIsSamePick(next, state.pick)) {
      return;
    }
    draw(next);
    onPick(next);
  };

  /**
   * Picks the category at a point, on each category axis, as a click there does, for a tap or a key.
   * A tap picks on the plot it falls inside. A key picks on the plot nearest its mark, which can lie
   * just past the plot's edge, as a bar's base does. Says whether a plot with a category axis took it.
   */
  const pickCategoryAt = (point: StepAt, mode: 'add' | 'replace', reach: 'inside' | 'nearest'): boolean => {
    const panels = surface.panels();
    const panel = findPanel();
    function findPanel(): PickPanel | undefined {
      if (reach === 'inside') {
        return panels.find(({box}) => checkHoldsPoint(box, point));
      }
      return panels.toSorted((a, b) => computeDistance(a.box, point) - computeDistance(b.box, point))[0];
    }
    const axes = pick.channels.map(channel => {
      if (channel === 'x' || channel === 'y') {
        return panel?.axis(channel);
      }
      return undefined;
    });
    if (panel === undefined || !axes.some(axis => axis?.kind === 'bands')) {
      return false;
    }
    report(
      pick.channels.map((channel, index) => {
        const current = state.pick[index] ?? {kind: 'all'};
        const axis = axes[index];
        if (axis?.kind !== 'bands') {
          return current;
        }
        const box = panel.box;
        const at = readPosition();
        function readPosition(): number {
          if (channel === 'x') {
            return point.x - box.left;
          }
          return point.y - box.top;
        }
        return computeClickPart(axis, at, current, mode);
      })
    );
    return true;
  };

  const finishGesture = (gesture: Gesture): void => {
    clearTimeout(gesture.pressTimer);
    state.gesture = undefined;
    root.removeAttribute('data-brushing');
    const panel = surface.panels()[gesture.panel];
    if (!gesture.isBrushing || panel === undefined) {
      return;
    }
    const box = panel.box;
    const isClick = checkIsClick(gesture.endX - gesture.startX, gesture.endY - gesture.startY);
    report(
      pick.channels.map((channel, index) => {
        const current = state.pick[index] ?? {kind: 'all'};
        // A drag across marks picks their categories, as a drag across bars on a category axis does.
        if (channel === 'color' && !isClick && seriesDrag !== undefined) {
          return computeSeriesDragPart(seriesDrag, gesture, brushBox(gesture.panel) ?? box, current);
        }
        // A legend picks by its own entries, and points are picked by their marks, not along an axis.
        const gestureKind = isClick ? 'click' : 'drag';
        return computeAxisGesturePart(panel, channel, gesture, current, gestureKind);
      })
    );
  };

  const handleDown = (event: PointerEvent): void => {
    // A second finger makes a pinch, not a brush, and Ctrl or ⌘ with a drag pans a chart that zooms.
    if (state.gesture !== undefined && state.gesture.pointerId !== event.pointerId) {
      cancelGesture();
      return;
    }
    const panels = surface.panels();
    const panel = panels.findIndex(candidate => checkIsInside(candidate.box, event));
    if (
      brushChannels().length === 0 ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      panel === -1
    ) {
      return;
    }
    const gesture: Gesture = {
      pointerId: event.pointerId,
      panel,
      startX: event.clientX,
      startY: event.clientY,
      endX: event.clientX,
      endY: event.clientY,
      isAdding: event.shiftKey,
      isBrushing: event.pointerType !== 'touch',
      pressTimer: undefined
    };
    if (event.pointerType === 'touch') {
      gesture.pressTimer = setTimeout(() => {
        gesture.isBrushing = true;
        root.setAttribute('data-brushing', '');
        drawBrush(layer, gesture, brushChannels(), brushBox(panel) ?? root.getBoundingClientRect());
      }, LONG_PRESS_MS);
    }
    state.gesture = gesture;
  };

  const updateGesture = (event: PointerEvent): Gesture | undefined => {
    const gesture = state.gesture;
    if (gesture?.pointerId !== event.pointerId) {
      return undefined;
    }
    gesture.endX = event.clientX;
    gesture.endY = event.clientY;
    return gesture;
  };

  const handleMove = (event: PointerEvent): void => {
    const gesture = updateGesture(event);
    if (gesture === undefined) {
      return;
    }
    if (!gesture.isBrushing) {
      // A finger that moves before its press settles is scrolling the page.
      if (Math.hypot(gesture.endX - gesture.startX, gesture.endY - gesture.startY) > PRESS_SLOP) {
        clearTimeout(gesture.pressTimer);
        state.gesture = undefined;
      }
      return;
    }
    // The crosshair waits until the press moves too far to be a click, so a click on a legend entry
    // drawn inside the plot keeps its pointer.
    if (!checkIsClick(gesture.endX - gesture.startX, gesture.endY - gesture.startY)) {
      root.setAttribute('data-brushing', '');
    }
    const box = brushBox(gesture.panel);
    if (box !== undefined) {
      drawBrush(layer, gesture, brushChannels(), box);
    }
  };

  const handleUp = (event: PointerEvent): void => {
    const gesture = updateGesture(event);
    if (gesture === undefined) {
      return;
    }
    // A finger lifted before its press settles tapped, which picks a category as a click does. A tap
    // leaves a range as it is, since a finger brushes past a chart as it scrolls.
    if (!gesture.isBrushing) {
      clearTimeout(gesture.pressTimer);
      state.gesture = undefined;
      const mode = gesture.isAdding ? 'add' : 'replace';
      pickCategoryAt({x: event.clientX, y: event.clientY}, mode, 'inside');
      return;
    }
    finishGesture(gesture);
  };

  const handleCancel = (event: PointerEvent): void => {
    const gesture = state.gesture;
    if (gesture?.pointerId === event.pointerId) {
      cancelGesture();
    }
  };

  // Once a held press has turned into a brush, the page stays put under the finger. Before then the
  // finger scrolls, so this listener is not passive but cancels only a brushing touch.
  const handleTouchMove = (event: TouchEvent): void => {
    if (state.gesture?.isBrushing === true) {
      event.preventDefault();
    }
  };

  const handleKey = (event: KeyboardEvent): void => {
    if (checkIsFrameShortcut(event)) {
      return;
    }
    if (event.key === 'Escape') {
      report(pick.channels.map((): ChartPickPart => ({kind: 'all'})));
      return;
    }
    // Enter or Space on the mark the keyboard is on picks its category, as a click on it does.
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    const stepped = readStepped();
    const mode = event.shiftKey ? 'add' : 'replace';
    if (stepped !== undefined && pickCategoryAt(stepped, mode, 'nearest')) {
      event.preventDefault();
    }
  };

  // The legend's listeners on the frame's root, which outlives this chart, end as it is disposed.
  const listening = new AbortController();
  const colorIndex = pick.channels.indexOf('color');
  const legend = colorIndex === -1 ? undefined : surface.legend;
  if (legend !== undefined) {
    legend.listen((category, mode) => {
      if (!hasLiveBinding && mode !== 'toggle') {
        return;
      }
      const current = state.pick[colorIndex] ?? {kind: 'all'};
      let next: ChartPickPart;
      if (category === undefined) {
        next = {kind: 'all'};
      } else {
        next = pickCategory(current, category, mode, legend.categories());
      }
      const updated = state.pick.map((part, index) => {
        if (index === colorIndex) {
          return next;
        }
        return part;
      });
      report(updated);
    }, listening.signal);
    // The entry under a mouse says it picks by its label underlined, with no shape behind it, since a
    // legend's rows sit too close for one. The pointer is for links alone, so the cursor stays as it is.
    const showHovered = (labels: readonly Element[]): void => {
      for (const label of root.querySelectorAll('[data-legend-hovered]')) {
        label.removeAttribute('data-legend-hovered');
      }
      for (const label of labels) {
        label.setAttribute('data-legend-hovered', '');
      }
      if (labels.length === 0) {
        root.removeAttribute('data-over-legend');
      } else {
        root.setAttribute('data-over-legend', '');
      }
    };
    root.addEventListener(
      'pointermove',
      event => {
        const entries = legend.entries();
        const entry = readEntry();
        function readEntry(): number | undefined {
          if (event.pointerType !== 'mouse') {
            return undefined;
          }
          return findLegendEntry(entries, event.clientX, event.clientY);
        }
        const elements = readElements();
        function readElements(): readonly Element[] {
          if (entry === undefined) {
            return [];
          }
          return entries[entry] ?? [];
        }
        showHovered(elements.filter(checkIsLegendLabel));
      },
      {signal: listening.signal}
    );
    root.addEventListener('pointerleave', () => showHovered([]), {signal: listening.signal});
    listening.signal.addEventListener('abort', () => showHovered([]));
  }

  if (hasLiveBinding) {
    root.addEventListener('pointerdown', handleDown);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    root.addEventListener('touchmove', handleTouchMove, {passive: false});
    root.addEventListener('keydown', handleKey);
  }

  return {
    show: next => draw(next),
    dispose: () => {
      listening.abort();
      observer.disconnect();
      resize.disconnect();
      if (redraw.frame !== undefined) {
        cancelAnimationFrame(redraw.frame);
      }
      root.removeEventListener('pointerdown', handleDown);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      root.removeEventListener('touchmove', handleTouchMove);
      root.removeEventListener('keydown', handleKey);
      clearTimeout(state.gesture?.pressTimer);
      root.removeAttribute('data-brushing');
      root.removeAttribute('data-picking');
      if (tabIndex === null) {
        root.removeAttribute('tabindex');
      } else {
        root.setAttribute('tabindex', tabIndex);
      }
      layer.remove();
      style.remove();
    }
  };
}

function computeAxisGesturePart(
  panel: PickPanel,
  channel: ChartPickChannel,
  gesture: Gesture,
  current: ChartPickPart,
  gestureKind: 'click' | 'drag'
): ChartPickPart {
  if (channel !== 'x' && channel !== 'y') {
    return current;
  }
  const axis = panel.axis(channel);
  if (axis === undefined) {
    return current;
  }
  const interval = computeGestureInterval(channel, gesture, panel.box);
  if (gestureKind === 'click') {
    const mode = gesture.isAdding ? 'add' : 'replace';
    return computeClickPart(axis, interval[0], current, mode);
  }
  return computeDragPart(axis, interval);
}

function computeSeriesDragPart(
  drag: NonNullable<PickSurface['legend']['drag']>,
  gesture: Gesture,
  band: DOMRect,
  current: ChartPickPart
): ChartPickPart {
  const [top, bottom] = readVerticalExtent();
  function readVerticalExtent(): Interval {
    if (drag.extent() === 'box') {
      return [Math.min(gesture.startY, gesture.endY), Math.max(gesture.startY, gesture.endY)];
    }
    return [band.top, band.bottom];
  }
  const left = Math.min(gesture.startX, gesture.endX);
  const crossed = drag.crossed(new DOMRect(left, top, Math.abs(gesture.endX - gesture.startX), bottom - top));
  const kept = gesture.isAdding && current.kind === 'categories' ? current.categories : [];
  const categories = [...new Set([...kept, ...crossed])];
  return computeCategoriesPart(categories);
}

/** The legend's field, which the chart colors its marks by. */
export function findColorField(spec: Readonly<Record<string, unknown>>): string | undefined {
  const field = readVegaEncoding(spec, 'color')?.definition.field;
  return typeof field === 'string' ? field : undefined;
}

/**
 * A Vega scale as picking sees it. Vega's band scale has an `invert` too, so whether a scale holds
 * categories is read from its type.
 */
function computeVegaAxisMap(scale: VegaScale): AxisMap {
  if (CATEGORY_SCALES.has(scale.type) || scale.invert === undefined) {
    const width = scale.bandwidth?.() ?? 0;
    const half = (scale.step?.() ?? 0) / 2;
    return {
      kind: 'bands',
      bands: scale.domain().map(category => {
        const start = scale(category);
        if (width > 0) {
          return {category: toCategory(category), start, end: start + width};
        }
        return {category: toCategory(category), start: start - half, end: start + half};
      })
    };
  }
  const invert = scale.invert;
  return {kind: 'continuous', toPixel: value => scale(value), fromPixel: at => toNumber(invert(at))};
}

/** A gesture's extent along one axis, in the plot's own pixels, low then high. */
function computeGestureInterval(channel: 'x' | 'y', gesture: Gesture, box: DOMRect): Interval {
  const [start, end] = readEnds();
  function readEnds(): Interval {
    if (channel === 'x') {
      return [gesture.startX - box.left, gesture.endX - box.left];
    }
    return [gesture.startY - box.top, gesture.endY - box.top];
  }
  const size = channel === 'x' ? box.width : box.height;
  const clamp = (at: number): number => Math.min(size, Math.max(0, at));
  return [clamp(Math.min(start, end)), clamp(Math.max(start, end))];
}

/** A drag's pick along one axis: the values it spans, or the categories whose bands it touches. */
export function computeDragPart(axis: AxisMap, [low, high]: Interval): ChartPickPart {
  if (axis.kind === 'bands') {
    const categories = axis.bands
      .filter(band => checkOverlaps([band.start, band.end], [low, high]))
      .map(band => band.category);
    return computeCategoriesPart(categories);
  }
  const [start = 0, end = 0] = [axis.fromPixel(low), axis.fromPixel(high)].toSorted(
    (first, second) => first - second
  );
  if (axis.bins === undefined || axis.bins.edges.length < 2) {
    return {kind: 'range', range: [start, end]};
  }
  // A drag on a binned axis takes every bin it touches, as a drag across bars takes their categories.
  const {edges} = axis.bins;
  const from = edges.findLast(edge => edge <= start) ?? edges[0] ?? start;
  const to = edges.find(edge => edge >= end) ?? edges.at(-1) ?? end;
  return computeBinRange(axis.bins, from, to);
}

/**
 * A click's pick along one axis. On a category axis it picks the category under it, or with Shift
 * adds or removes it. On a number or time axis a click with no drag clears the pick.
 */
function computeClickPart(
  axis: AxisMap,
  at: number,
  current: ChartPickPart,
  mode: 'add' | 'replace'
): ChartPickPart {
  if (axis.kind === 'continuous') {
    // A click on a binned axis picks its bin, as a click on a bar picks its category.
    const value = axis.fromPixel(at);
    const edges = axis.bins?.edges ?? [];
    const index = edges.findIndex((edge, place) => edge <= value && value < (edges[place + 1] ?? -Infinity));
    const [from, to] = [edges[index], edges[index + 1]];
    if (axis.bins === undefined || from === undefined || to === undefined) {
      return {kind: 'all'};
    }
    return computeBinRange(axis.bins, from, to);
  }
  const band = axis.bands.find(candidate => checkOverlaps([candidate.start, candidate.end], [at, at]));
  if (band === undefined) {
    return {kind: 'all'};
  }
  return pickCategory(
    current,
    band.category,
    mode,
    axis.bands.map(({category}) => category)
  );
}

/**
 * Legend toggles follow independent category chips, in `known` order. Mark clicks replace the pick
 * or clear its sole category. Shift adds or removes a category from the marks' drawn selection.
 */
export function pickCategory(
  current: ChartPickPart,
  category: ChartCategory,
  mode: 'add' | 'replace' | 'toggle',
  known: readonly ChartCategory[]
): ChartPickPart {
  if (mode === 'toggle') {
    const selected = new Set(current.kind === 'categories' ? current.categories : []);
    if (!selected.delete(category)) {
      selected.add(category);
    }
    return computeCategoriesPart(known.filter(value => selected.has(value)));
  }
  const isOnlyPicked =
    current.kind === 'categories' && current.categories.length === 1 && current.categories[0] === category;
  if (mode === 'replace' && isOnlyPicked) {
    return {kind: 'all'};
  }
  if (mode === 'add' && current.kind === 'all') {
    return computeCategoriesPart(known.filter(picked => picked !== category));
  }
  return toggleCategory(current, category, mode);
}

/**
 * The legend entry nearest a point, by its place among the entries, or `undefined` off the legend. An
 * entry is a row a few pixels tall, so the nearest within a few pixels counts, as a finger needs.
 * @sideEffect Reads legend geometry from the DOM.
 */
export function findLegendEntry(
  entries: readonly (readonly Element[])[],
  x: number,
  y: number
): number | undefined {
  const distances = entries.map(elements => {
    const boxes = elements.map(element => element.getBoundingClientRect());
    if (boxes.length === 0) {
      return Number.POSITIVE_INFINITY;
    }
    const left = Math.min(...boxes.map(box => box.left));
    const right = Math.max(...boxes.map(box => box.right));
    const top = Math.min(...boxes.map(box => box.top));
    const bottom = Math.max(...boxes.map(box => box.bottom));
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  });
  const nearest = Math.min(...distances);
  // Inside an entry is nearest of all, so a click on one row is never taken by its neighbor.
  const inside = distances.findIndex(distance => distance === 0);
  if (inside !== -1) {
    return inside;
  }
  if (nearest <= LEGEND_SLOP) {
    return distances.indexOf(nearest);
  }
  return undefined;
}

export function checkBoxesOverlap(first: DOMRect, second: DOMRect): boolean {
  return (
    first.right >= second.left &&
    first.left <= second.right &&
    first.bottom >= second.top &&
    first.top <= second.bottom
  );
}

/** Whether a pointer that moved `dx` and `dy` between its press and its release clicked, not dragged. */
export function checkIsClick(dx: number, dy: number): boolean {
  return Math.abs(dx) < CLICK_SLOP && Math.abs(dy) < CLICK_SLOP;
}

function toggleCategory(
  current: ChartPickPart,
  category: ChartCategory,
  mode: 'add' | 'replace'
): ChartPickPart {
  if (mode === 'replace' || current.kind !== 'categories') {
    return {kind: 'categories', categories: [category]};
  }
  if (current.categories.includes(category)) {
    return computeCategoriesPart(current.categories.filter(picked => picked !== category));
  }
  return computeCategoriesPart([...current.categories, category]);
}

function computeCategoriesPart(categories: readonly ChartCategory[]): ChartPickPart {
  if (categories.length === 0) {
    return {kind: 'all'};
  }
  return {kind: 'categories', categories};
}

function checkOverlaps(first: Interval, second: Interval): boolean {
  return first[0] <= second[1] && second[0] <= first[1];
}

/**
 * The plots of a Vega view a reader picks in, on screen: each cell of a facet, which share the view's
 * scales, the first view of a concatenation, whose scales its name prefixes, or the view's one plot.
 * Vega draws a background under each group's plot, which says where it lies.
 * @sideEffect Reads chart geometry from the DOM.
 */
function findVegaPanels(
  root: HTMLElement,
  view: VegaPickView,
  zoom: number
): readonly {readonly box: DOMRect; readonly scalePrefix: string}[] {
  const backgrounds = (name: string): readonly DOMRect[] =>
    [...root.querySelectorAll(`svg g.mark-group.${name} > g > path.background`)].map(path =>
      path.getBoundingClientRect()
    );
  const cells = backgrounds('cell');
  if (cells.length > 0) {
    return cells.map(box => ({box, scalePrefix: ''}));
  }
  const [first] = backgrounds('concat_0_group');
  if (first !== undefined) {
    return [{box: first, scalePrefix: 'concat_0_'}];
  }
  // The plot starts at the view's origin, which Vega counts from inside its padding.
  const bounds = (root.querySelector('svg') ?? root).getBoundingClientRect();
  const [left, top] = view.origin();
  const padding = view.padding();
  const box = new DOMRect(
    bounds.left + (left + (padding.left ?? 0)) * zoom,
    bounds.top + (top + (padding.top ?? 0)) * zoom,
    view.width() * zoom,
    view.height() * zoom
  );
  return [{box, scalePrefix: ''}];
}

/** An axis whose pixels the page draws `zoom` times their size. */
function scaleAxisMap(axis: AxisMap, zoom: number): AxisMap {
  if (zoom === 1) {
    return axis;
  }
  if (axis.kind === 'bands') {
    return {
      kind: 'bands',
      bands: axis.bands.map(band => ({...band, start: band.start * zoom, end: band.end * zoom}))
    };
  }
  return {...axis, toPixel: value => axis.toPixel(value) * zoom, fromPixel: at => axis.fromPixel(at / zoom)};
}

/**
 * The edges of the bins a Vega chart draws along `channel`, read from its bars' data, or `undefined`
 * for an axis that isn't binned. Vega-Lite names a bin's ends `bin_…` and `bin_…_end`, and the field
 * along this axis is the one the scale places each bar's edge at.
 * @sideEffect Reads Vega's scene graph and scale.
 */
function findVegaBins(
  view: VegaPickView,
  scale: VegaScale,
  channel: 'x' | 'y'
): readonly number[] | undefined {
  const edges = new Set<number>();
  const visit = (node: SceneNode): void => {
    for (const item of node.items ?? []) {
      if (node.marktype === 'rect') {
        addBinEdges(edges, item, scale, channel);
      }
      visit(item);
    }
  };
  visit(view.scenegraph().root as SceneNode);
  if (edges.size < 2) {
    return undefined;
  }
  return [...edges].toSorted((first, second) => first - second);
}

function addBinEdges(edges: Set<number>, item: SceneNode, scale: VegaScale, channel: 'x' | 'y'): void {
  const datum = item.datum;
  if (datum === undefined) {
    return;
  }
  const place = channel === 'x' ? (item.x ?? 0) : (item.y ?? 0) + (item.height ?? 0);
  const start = Object.keys(datum).find(
    key => key.startsWith('bin_') && `${key}_end` in datum && Math.abs(scale(datum[key]) - place) <= BIN_SLOP
  );
  if (start !== undefined) {
    edges.add(toNumber(datum[start]));
    edges.add(toNumber(datum[`${start}_end`]));
  }
}

/** A chart's scale by name, or `undefined` for one it lacks. @sideEffect Reads the Vega view. */
function readScale(view: VegaPickView, name: string): VegaScale | undefined {
  try {
    return view.scale(name);
  } catch {
    return undefined;
  }
}

/**
 * The categories of a Vega chart's marks that a box on screen crosses: each mark's element holds its
 * scene item, whose datum names its category. The pick puts them in the legend's order. Only bars,
 * points and violins count: a line's or an area's box spans the whole series, so any drag would cross it.
 * @sideEffect Reads chart geometry and scene data from the DOM.
 */
function findCrossedCategories(
  root: HTMLElement,
  colorField: string | undefined,
  box: DOMRect
): readonly ChartCategory[] {
  const found = new Set<ChartCategory>();
  const marks = root.querySelectorAll<SVGElement>(
    '.mark-rect.role-mark > *, .mark-symbol.role-mark > *, .mark-area.role-mark > *'
  );
  for (const element of marks) {
    const category = readCrossedCategory(element, colorField, box);
    if (category !== undefined) {
      found.add(category);
    }
  }
  return [...found];
}

function readCrossedCategory(
  element: SVGElement,
  colorField: string | undefined,
  box: DOMRect
): ChartCategory | undefined {
  // Vega attaches its scene item to the SVG element it rendered.
  const sceneElement = element as SVGElement & {readonly __data__?: SceneItem & {readonly orient?: string}};
  const item = sceneElement.__data__;
  if (
    item === undefined ||
    (element.parentElement?.classList.contains('mark-area') === true && item.orient !== 'horizontal')
  ) {
    return undefined;
  }
  if (!checkBoxesOverlap(element.getBoundingClientRect(), box)) {
    return undefined;
  }
  return readClickedCategory(item, colorField);
}

/** Whether a Vega chart draws violins. @sideEffect Reads the chart's DOM. */
function checkHasVegaViolins(root: HTMLElement): boolean {
  return [...root.querySelectorAll('.mark-area.role-mark > *')].some(
    element =>
      (element as unknown as {readonly __data__?: {readonly orient?: string}}).__data__?.orient ===
      'horizontal'
  );
}

/** The smallest box that holds every box in `boxes`, or `undefined` for none. */
function computeUnion(boxes: readonly DOMRect[]): DOMRect | undefined {
  if (boxes.length === 0) {
    return undefined;
  }
  const left = Math.min(...boxes.map(box => box.left));
  const top = Math.min(...boxes.map(box => box.top));
  const right = Math.max(...boxes.map(box => box.right));
  const bottom = Math.max(...boxes.map(box => box.bottom));
  return new DOMRect(left, top, right - left, bottom - top);
}

/**
 * The axes a drag draws along: a pick's own axes, or for a pick of series, both for a box or x alone
 * for a band across.
 */
function computeBrushChannels(
  axisChannels: readonly ('x' | 'y')[],
  extent: SeriesDragExtent | undefined
): readonly ('x' | 'y')[] {
  if (extent === 'box') {
    return ['x', 'y'];
  }
  if (extent === 'across') {
    return ['x'];
  }
  return axisChannels;
}

/** A Vega legend's entries. @sideEffect Reads the chart's DOM. */
function readVegaLegendEntries(root: HTMLElement): readonly (readonly Element[])[] {
  const labels = [...root.querySelectorAll<SVGElement>('.role-legend-label > *')];
  const symbols = [...root.querySelectorAll<SVGElement>('.role-legend-symbol > *')];
  return labels.map((label, at) =>
    [label, symbols[at]].filter((item): item is SVGElement => item !== undefined)
  );
}

/**
 * An entry's own data identifies it across independent legends and formatted labels.
 * @sideEffect Reads Vega's scene data from the DOM.
 */
function readLegendCategory(elements: readonly Element[]): ChartCategory | undefined {
  for (const element of elements) {
    const item = (element as Element & {readonly __data__?: SceneItem}).__data__;
    if (item?.datum?.value !== undefined) {
      return toCategory(item.datum.value);
    }
  }
  return undefined;
}

function readClickedCategory(
  item: SceneItem | null,
  colorField: string | undefined
): ChartCategory | undefined {
  const datum = item?.datum;
  if (datum === undefined) {
    return undefined;
  }
  const role = item?.mark?.role ?? '';
  let value: unknown;
  if (role.startsWith('legend')) {
    value = datum.value;
  } else {
    value = readField(datum, colorField);
  }
  if (value === undefined) {
    return undefined;
  }
  return toCategory(value);
}

function readField(datum: Readonly<Record<string, unknown>>, field: string | undefined): unknown {
  return field === undefined ? undefined : datum[field];
}

/** @sideEffect Draws a brush under the reader's pointer while it drags. */
function drawBrush(
  layer: HTMLElement,
  gesture: Gesture,
  channels: readonly ('x' | 'y')[],
  box: DOMRect
): void {
  const rootBox = layer.getBoundingClientRect();
  const x = readInterval('x', box.width);
  const y = readInterval('y', box.height);
  function readInterval(channel: 'x' | 'y', size: number): Interval {
    if (channels.includes(channel)) {
      return computeGestureInterval(channel, gesture, box);
    }
    return [0, size];
  }
  layer.replaceChildren(
    createBox(
      box.left - rootBox.left + x[0],
      box.top - rootBox.top + y[0],
      Math.max(x[1] - x[0], 1),
      Math.max(y[1] - y[0], 1)
    )
  );
}

/** @sideEffect Draws a pick as boxes over each plot: a range's span, or each picked category's band. */
function drawPick(
  layer: HTMLElement,
  root: HTMLElement,
  panels: readonly PickPanel[],
  channels: readonly ChartPickChannel[],
  pick: readonly ChartPickPart[]
): void {
  const rootBox = root.getBoundingClientRect();
  const selected = pick.map(part => {
    if (part.kind === 'categories') {
      return new Set(part.categories.map(String));
    }
    return undefined;
  });
  const fragment = document.createDocumentFragment();
  for (const panel of panels) {
    drawPanelPick(fragment, panel, rootBox, channels, pick, selected);
  }
  layer.replaceChildren(fragment);
}

/** Resolves the selected spans in a panel's own coordinate system. */
function readPanelSpans(
  panel: PickPanel,
  channel: 'x' | 'y',
  channels: readonly ChartPickChannel[],
  pick: readonly ChartPickPart[],
  selected: readonly (ReadonlySet<string> | undefined)[]
): readonly Interval[] | undefined {
  const index = channels.indexOf(channel);
  const part = pick[index];
  const axis = readAxis();
  function readAxis(): AxisMap | undefined {
    if (index === -1) {
      return undefined;
    }
    return panel.axis(channel);
  }
  if (part === undefined || part.kind === 'all' || axis === undefined) {
    return undefined;
  }
  const size = channel === 'x' ? panel.box.width : panel.box.height;
  const spans: Interval[] = [];
  for (const span of computeSpans(axis, part, selected[index])) {
    const clipped = clipSpan(span, size);
    if (clipped !== undefined) {
      spans.push(clipped);
    }
  }
  return spans;
}

function clipSpan([start, end]: Interval, size: number): Interval | undefined {
  if (start === end) {
    return clipPointSpan(start, size);
  }
  const clippedStart = Math.max(start, 0);
  if (clippedStart >= Math.min(end, size)) {
    return undefined;
  }
  return [clippedStart, Math.min(Math.max(end, start + 1), size)];
}

function clipPointSpan(at: number, size: number): Interval | undefined {
  if (at < 0 || at > size || size <= 0) {
    return undefined;
  }
  const start = Math.max(Math.min(at, size - 1), 0);
  return [start, Math.min(start + 1, size)];
}

/** Draws the selected spans in one panel, using clipped unions when both axes have multiple bands. */
function drawPanelPick(
  fragment: DocumentFragment,
  panel: PickPanel,
  rootBox: DOMRect,
  channels: readonly ChartPickChannel[],
  pick: readonly ChartPickPart[],
  selected: readonly (ReadonlySet<string> | undefined)[]
): void {
  const xs = readPanelSpans(panel, 'x', channels, pick, selected);
  const ys = readPanelSpans(panel, 'y', channels, pick, selected);
  if (xs === undefined && ys === undefined) {
    return;
  }
  const {box} = panel;
  const horizontal = xs ?? [[0, box.width] as const];
  const vertical = ys ?? [[0, box.height] as const];
  if (horizontal.length === 0 || vertical.length === 0) {
    return;
  }
  const panelLayer = document.createElement('div');
  panelLayer.style.cssText = `position:absolute;overflow:hidden;left:${box.left - rootBox.left}px;top:${box.top - rootBox.top}px;width:${box.width}px;height:${box.height}px`;
  fragment.append(panelLayer);
  if (horizontal.length > 1 && vertical.length > 1) {
    panelLayer.append(createIntersection(0, 0, box.width, box.height, horizontal, vertical));
    return;
  }
  drawBoxSpans(panelLayer, 0, 0, horizontal, vertical);
}

/** @sideEffect Appends boxes for the selected axis spans. */
function drawBoxSpans(
  fragment: HTMLElement,
  left: number,
  top: number,
  xs: readonly Interval[],
  ys: readonly Interval[]
): void {
  for (const x of xs) {
    for (const y of ys) {
      fragment.append(createBox(left + x[0], top + y[0], x[1] - x[0], y[1] - y[0]));
    }
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const clipSequence = {next: 0};

/** Draws the intersection of two band unions without constructing their Cartesian product. */
function createIntersection(
  left: number,
  top: number,
  width: number,
  height: number,
  xs: readonly Interval[],
  ys: readonly Interval[]
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible';
  svg.setAttribute('aria-hidden', 'true');
  const id = `typerion-pick-${clipSequence.next++}`;
  const xClip = createSpanClip(`${id}-x`, xs, 'x', left, top, width, height);
  const yClip = createSpanClip(`${id}-y`, ys, 'y', left, top, width, height);
  const defs = document.createElementNS(SVG_NS, 'defs');
  defs.append(xClip, yClip);
  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('clip-path', `url(#${id}-x)`);
  const fill = document.createElementNS(SVG_NS, 'rect');
  fill.setAttribute('x', String(left));
  fill.setAttribute('y', String(top));
  fill.setAttribute('width', String(width));
  fill.setAttribute('height', String(height));
  fill.setAttribute('clip-path', `url(#${id}-y)`);
  fill.setAttribute('data-pick-fill', '');
  group.append(fill);
  const vertical = createSpanEdges(xs, 'x', left, top, width, height);
  vertical.setAttribute('clip-path', `url(#${id}-y)`);
  const horizontal = createSpanEdges(ys, 'y', left, top, width, height);
  horizontal.setAttribute('clip-path', `url(#${id}-x)`);
  svg.append(defs, group, vertical, horizontal);
  return svg;
}

function createSpanClip(
  id: string,
  spans: readonly Interval[],
  channel: 'x' | 'y',
  left: number,
  top: number,
  width: number,
  height: number
): SVGClipPathElement {
  const clip = document.createElementNS(SVG_NS, 'clipPath');
  clip.id = id;
  for (const [start, end] of spans) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    const x = channel === 'x' ? start : 0;
    const y = channel === 'y' ? start : 0;
    const spanWidth = channel === 'x' ? end - start : width;
    const spanHeight = channel === 'y' ? end - start : height;
    rect.setAttribute('x', String(left + x));
    rect.setAttribute('y', String(top + y));
    rect.setAttribute('width', String(spanWidth));
    rect.setAttribute('height', String(spanHeight));
    clip.append(rect);
  }
  return clip;
}

function createSpanEdges(
  spans: readonly Interval[],
  channel: 'x' | 'y',
  left: number,
  top: number,
  width: number,
  height: number
): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  const commands = spans.map(([start, end]) => {
    const inset = Math.min((end - start) / 2, 0.5);
    const first = start + inset;
    const last = end - inset;
    if (channel === 'x') {
      return `M${left + first} ${top}v${height} M${left + last} ${top}v${height}`;
    }
    return `M${left} ${top + first}h${width} M${left} ${top + last}h${width}`;
  });
  path.setAttribute('d', commands.join(' '));
  path.setAttribute('data-pick-stroke', '');
  return path;
}

/** Where a part lies along its axis, in the plot's pixels. */
function computeSpans(
  axis: AxisMap,
  part: ChartPickPart,
  selected: ReadonlySet<string> | undefined
): readonly Interval[] {
  if (part.kind === 'range' && axis.kind === 'continuous') {
    const ends = [axis.toPixel(part.range[0]), axis.toPixel(part.range[1])].toSorted(
      (first, second) => first - second
    );
    return [[ends[0] ?? 0, ends[1] ?? 0]];
  }
  if (part.kind === 'categories' && axis.kind === 'bands') {
    return axis.bands
      .filter(band => selected?.has(String(band.category)) === true)
      .map(band => [band.start, band.end] as const);
  }
  return [];
}

/** @sideEffect Reads native scene identities for marks and independent legend entries. */
function computeVegaPaint(root: HTMLElement, colorField: string | undefined) {
  const categories = new Map<SVGElement, ChartCategory>();
  for (const element of root.querySelectorAll<SVGElement>('.role-mark > *')) {
    const item = (element as SVGElement & {readonly __data__?: SceneItem | SceneItem[]}).__data__;
    const category = readClickedCategory((Array.isArray(item) ? item[0] : item) ?? null, colorField);
    if (category !== undefined) {
      categories.set(element, category);
    }
  }
  for (const elements of readVegaLegendEntries(root)) {
    const category = readLegendCategory(elements);
    if (category !== undefined) {
      for (const element of elements) {
        categories.set(element as SVGElement, category);
      }
    }
  }
  return createCategoryPainter(categories);
}

/** @sideEffect Creates a DOM element. */
function createBox(left: number, top: number, width: number, height: number): HTMLElement {
  const box = document.createElement('div');
  box.setAttribute('data-pick-box', '');
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.width = `${width}px`;
  box.style.height = `${height}px`;
  return box;
}

/** Whether `box` holds `point`, edges included. */
function checkHoldsPoint(box: DOMRect, point: StepAt): boolean {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

/** How far `point` lies outside `box`, or 0 inside it. */
function computeDistance(box: DOMRect, point: StepAt): number {
  const dx = Math.max(box.left - point.x, 0, point.x - box.right);
  const dy = Math.max(box.top - point.y, 0, point.y - box.bottom);
  return Math.hypot(dx, dy);
}

function checkIsInside(box: DOMRect, event: PointerEvent): boolean {
  return (
    event.clientX >= box.left &&
    event.clientX <= box.right &&
    event.clientY >= box.top &&
    event.clientY <= box.bottom
  );
}

/** A legend entry's words, drawn as SVG text or, as some libraries draw their legends, HTML. */
function checkIsLegendLabel(element: Element): boolean {
  if (element instanceof SVGTextElement) {
    return true;
  }
  return element instanceof HTMLElement && (element.textContent ?? '').trim() !== '';
}
