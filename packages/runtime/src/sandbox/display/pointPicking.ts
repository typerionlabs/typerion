/*
 * Picking marks on a Vega chart in its display frame: a click or a tap on a mark
 * picks it, another on the same mark lets it go, and by keyboard, Enter or Space picks the mark the arrow
 * keys stepped to. Escape lets go of every mark. A pick of one mark holds one, and a click on another
 * moves it. A pick of points holds several, and each click adds or removes one. A picked mark wears a
 * ring the frame draws over the chart. On a pick of points, a mark the frame finds its own filled shape
 * for, a slice, a country or a bar, is outlined instead, and the marks not picked fade. On a touch
 * screen one finger still scrolls: the browser cancels a pointer it scrolls with, so only a finger that
 * lifts where it pressed picks. The frame only draws and reports. The page holds the pick.
 */

import {PALETTE} from '@typerionlabs/ui/palette';

import {clampPick} from '#/lib/chartPick.ts';
import {checkIsFrameShortcut, findNearest, TAP_SLOP} from '#/sandbox/display/chartHover.ts';
import type {ChartHover, HoverMark} from '#/sandbox/display/chartHover.ts';
import type {ChartPicking} from '#/sandbox/display/chartPicking.ts';
import type {ChartPickAxis, ChartPickPart, ChartPoint} from '#/schemas/chartPicks.ts';

/*
 * Types.
 */

/** A pick of one mark, or of points, any number of them. */
export type PickMode = 'one' | 'many';

/*
 * Constants.
 */

/** A mouse that moves less than this between press and release clicked rather than dragged. */
const CLICK_SLOP = 3;

/** How wide the ring around a picked point is, in CSS pixels. */
const RING_PX = 16;

/** How far the ring stands off a picked bar's edges, in CSS pixels. */
const RING_GAP_PX = 2;

/**
 * How long the ring follows its mark after the reader's last gesture, while the library draws a zoom,
 * a pan or a resize in its own time.
 */
const FOLLOW_MS = 400;

const POINT_CSS = `
[data-point-picking] { position: relative; -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }
[data-point-ring] {
  position: absolute; top: 0; left: 0; z-index: 1; box-sizing: border-box; pointer-events: none;
  border: 2px solid light-dark(${PALETTE.light.accent}, ${PALETTE.dark.accent});
  box-shadow: 0 0 0 2px light-dark(${PALETTE.light.surface}, ${PALETTE.dark.surface});
}
[data-point-ring][data-shape="point"] { border-radius: 50%; }
[data-point-ring][data-shape="bar"] { border-radius: 3px; }
[data-point-ring][hidden] { display: none; }
[data-mark-picked] {
  stroke: light-dark(${PALETTE.light.accent}, ${PALETTE.dark.accent}) !important;
  stroke-width: 2px !important; stroke-opacity: 1 !important; opacity: 1 !important;
}
[data-mark-unpicked] { opacity: 0.45 !important; }
`;

/** The elements that can be a mark's own shape, filled, as a slice, a country, a bar or a dot is. */
const SHAPE_TAGS: ReadonlySet<string> = new Set(['path', 'polygon', 'rect', 'circle', 'ellipse', 'use']);

/*
 * Helpers.
 */

/**
 * Lets the reader pick marks among `readMarks`, each known by its `point`, one at a time or several,
 * and draws the pick the page holds. Marks without a `point`, such as a bar Vega aggregates, show their
 * details but can't be picked.
 * @sideEffect Adds rings, a stylesheet and listeners to the frame, and marks the chart's shapes.
 */
export function attachPointPicking(
  root: HTMLElement,
  readMarks: () => readonly HoverMark[],
  hover: ChartHover,
  onPick: (pick: readonly ChartPickPart[]) => void,
  mode: PickMode,
  axes: readonly ChartPickAxis[]
): ChartPicking {
  const style = document.createElement('style');
  style.textContent = POINT_CSS;
  document.head.append(style);
  root.setAttribute('data-point-picking', '');
  const state: {
    picked: readonly ChartPoint[];
    rings: readonly HTMLElement[];
    marked: readonly Element[];
    press: {readonly id: number; readonly x: number; readonly y: number; readonly slop: number} | undefined;
    followUntil: number;
    frame: number | undefined;
  } = {picked: [], rings: [], marked: [], press: undefined, followUntil: 0, frame: undefined};

  const readPickable = (): readonly HoverMark[] => readMarks().filter(mark => mark.point !== undefined);

  // Each pickable mark's own shape, on a pick of points, when every mark has one of its own.
  const readShapes = (marks: readonly HoverMark[]): readonly (Element | undefined)[] => {
    if (mode === 'many') {
      return findShapes(root, marks);
    }
    return marks.map(() => undefined);
  };

  const place = (): void => {
    const marks = readPickable();
    const shapes = readShapes(marks);
    const selected = new Map<number, Set<number>>();
    for (const point of state.picked) {
      const indexes = selected.get(point.series) ?? new Set<number>();
      indexes.add(point.index);
      selected.set(point.series, indexes);
    }
    const isPicked = (mark: HoverMark): boolean =>
      mark.point !== undefined && selected.get(mark.point.series)?.has(mark.point.index) === true;
    for (const element of state.marked) {
      element.removeAttribute('data-mark-picked');
      element.removeAttribute('data-mark-unpicked');
    }
    state.marked = shapes.filter((shape): shape is Element => shape !== undefined);
    if (state.picked.length > 0) {
      for (const [index, shape] of shapes.entries()) {
        const mark = marks[index];
        if (shape !== undefined && mark !== undefined) {
          const attribute = isPicked(mark) ? 'data-mark-picked' : 'data-mark-unpicked';
          shape.setAttribute(attribute, '');
        }
      }
    }
    placeRings(marks.filter((mark, index) => shapes[index] === undefined && isPicked(mark)));
  };

  const placeRings = (marks: readonly HoverMark[]): void => {
    const added = Array.from({length: Math.max(0, marks.length - state.rings.length)}, () => {
      const ring = document.createElement('div');
      ring.setAttribute('data-point-ring', '');
      ring.setAttribute('aria-hidden', 'true');
      root.append(ring);
      return ring;
    });
    state.rings = [...state.rings, ...added];
    const box = root.getBoundingClientRect();
    for (const [index, ring] of state.rings.entries()) {
      const mark = marks[index];
      ring.hidden = mark === undefined;
      if (mark === undefined) {
        continue;
      }
      const shape = computeRingShape(mark);
      ring.dataset.shape = shape.kind;
      ring.style.left = `${shape.left - box.left}px`;
      ring.style.top = `${shape.top - box.top}px`;
      ring.style.width = `${shape.width}px`;
      ring.style.height = `${shape.height}px`;
    }
  };

  // The library draws a zoom, a pan or a resize in its own frames, so the marking follows for a moment.
  const follow = (): void => {
    state.followUntil = performance.now() + FOLLOW_MS;
    if (state.frame !== undefined) {
      return;
    }
    const step = (): void => {
      place();
      if (performance.now() < state.followUntil) {
        state.frame = requestAnimationFrame(step);
      } else {
        state.frame = undefined;
      }
    };
    state.frame = requestAnimationFrame(step);
  };

  const pick = (mark: HoverMark | undefined): void => {
    const point = mark?.point;
    const wasPicked = state.picked.some(picked => checkIsSamePoint(point, picked));
    const nextPoints = (): readonly ChartPoint[] => {
      if (point === undefined) {
        return [];
      }
      if (wasPicked) {
        return state.picked.filter(picked => !checkIsSamePoint(point, picked));
      }
      if (mode === 'one') {
        return [point];
      }
      return [...state.picked, point];
    };
    const points = nextPoints();
    const part = (): ChartPickPart => {
      const first = points[0];
      if (first === undefined) {
        return {kind: 'all'};
      }
      if (mode === 'one') {
        return {kind: 'point', point: first};
      }
      return {kind: 'points', points};
    };
    const next = clampPick(axes, [part()]);
    state.picked = readPoints(next[0]);
    place();
    onPick(next);
    const previous = wasPicked ? 'picked' : 'unpicked';
    hover.say(sayPick(mark, previous, mode, state.picked.length));
  };

  const handleDown = (event: PointerEvent): void => {
    // Ctrl or ⌘ with a drag pans a chart that zooms, which picks nothing.
    const isPlain = event.button === 0 && !event.ctrlKey && !event.metaKey;
    if (state.press !== undefined && state.press.id !== event.pointerId) {
      state.press = undefined;
      return;
    }
    if (!isPlain) {
      state.press = undefined;
      return;
    }
    const slop = event.pointerType === 'mouse' ? CLICK_SLOP : TAP_SLOP;
    state.press = {id: event.pointerId, x: event.clientX, y: event.clientY, slop};
  };

  const handleUp = (event: PointerEvent): void => {
    const press = state.press;
    if (press?.id !== event.pointerId) {
      return;
    }
    state.press = undefined;
    follow();
    if (press === undefined || Math.hypot(event.clientX - press.x, event.clientY - press.y) > press.slop) {
      return;
    }
    // A shape under the pointer is its mark, and else the nearest mark is. A click away from every mark
    // keeps the pick, so a near miss loses nothing.
    const marks = readPickable();
    const shapes = readShapes(marks);
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const at = findIndex();
    function findIndex(): number {
      if (under === null) {
        return -1;
      }
      return shapes.indexOf(under);
    }
    const mark = marks[at] ?? findNearest(marks, event.clientX, event.clientY);
    if (mark !== undefined) {
      pick(mark);
    }
  };

  // The browser takes a finger it scrolls the page with, which picks nothing.
  const handleCancel = (): void => {
    state.press = undefined;
  };

  const handleKey = (event: KeyboardEvent): void => {
    if (checkIsFrameShortcut(event)) {
      return;
    }
    if (event.key === 'Escape') {
      if (state.picked.length > 0) {
        pick(undefined);
      }
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') {
      follow();
      return;
    }
    const stepped = hover.readStepped();
    if (stepped?.point === undefined) {
      return;
    }
    event.preventDefault();
    pick(stepped);
  };

  const observer = new ResizeObserver(follow);
  observer.observe(root);
  root.addEventListener('pointerdown', handleDown);
  // A press that starts on the chart can end outside it.
  window.addEventListener('pointerup', handleUp);
  window.addEventListener('pointercancel', handleCancel);
  root.addEventListener('keydown', handleKey);
  root.addEventListener('wheel', follow, {passive: true});
  root.addEventListener('touchend', follow, {passive: true});

  return {
    show: next => {
      state.picked = readPoints(next[0]);
      place();
    },
    dispose: () => {
      observer.disconnect();
      if (state.frame !== undefined) {
        cancelAnimationFrame(state.frame);
      }
      root.removeEventListener('pointerdown', handleDown);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      root.removeEventListener('keydown', handleKey);
      root.removeEventListener('wheel', follow);
      root.removeEventListener('touchend', follow);
      root.removeAttribute('data-point-picking');
      for (const element of state.marked) {
        element.removeAttribute('data-mark-picked');
        element.removeAttribute('data-mark-unpicked');
      }
      for (const ring of state.rings) {
        ring.remove();
      }
      style.remove();
    }
  };
}

/** The marks a part picks: its one point, its points, or none. */
function readPoints(part: ChartPickPart | undefined): readonly ChartPoint[] {
  if (part?.kind === 'point') {
    return [part.point];
  }
  if (part?.kind === 'points') {
    return part.points;
  }
  return [];
}

/** What the chart says of a pick, in hover's words: "Picked Kind: rain. 2 picked." */
function sayPick(
  mark: HoverMark | undefined,
  previous: 'picked' | 'unpicked',
  mode: PickMode,
  count: number
): string {
  if (mark === undefined) {
    return mode === 'one' ? 'Pick cleared.' : 'Picks cleared.';
  }
  const details = mark.lines.join(', ');
  if (mode === 'one') {
    return previous === 'picked' ? 'Pick cleared.' : `Picked ${details}.`;
  }
  const verb = previous === 'picked' ? 'Let go of' : 'Picked';
  return `${verb} ${details}. ${count} picked.`;
}

/**
 * Each mark's own filled shape in the chart: the element its library drew it as, or else the element
 * drawn where the mark lies. A mark whose place shows none, or whose shape another mark shares, as a
 * line's points share its path, has none, and wears a ring.
 * @sideEffect Reads the elements and styles under the marks.
 */
function findShapes(root: HTMLElement, marks: readonly HoverMark[]): readonly (Element | undefined)[] {
  const found = marks.map(mark => {
    // A bar's own point is its value's end, on its edge, so its rectangle's middle finds it.
    const [x, y] = readCenter();
    function readCenter(): readonly [number, number] {
      if (mark.box === undefined) {
        return [mark.x, mark.y];
      }
      return [(mark.box.left + mark.box.right) / 2, (mark.box.top + mark.box.bottom) / 2];
    }
    const element = mark.shape ?? document.elementFromPoint(x, y);
    if (element !== null && root.contains(element) && checkIsFilledShape(element)) {
      return element;
    }
    return undefined;
  });
  const counts = found.reduce((seen, element) => {
    if (element !== undefined) {
      seen.set(element, (seen.get(element) ?? 0) + 1);
    }
    return seen;
  }, new Map<Element, number>());
  return found.map(element => {
    if (element !== undefined && counts.get(element) === 1) {
      return element;
    }
    return undefined;
  });
}

/** @sideEffect Reads the element's computed style. */
function checkIsFilledShape(element: Element): boolean {
  if (!SHAPE_TAGS.has(element.tagName.toLowerCase()) || element.closest('svg') === null) {
    return false;
  }
  const fill = getComputedStyle(element).fill;
  return fill !== 'none' && fill !== 'transparent' && fill !== 'rgba(0, 0, 0, 0)';
}

function checkIsSamePoint(first: ChartPoint | undefined, second: ChartPoint | undefined): boolean {
  return (
    first !== undefined &&
    second !== undefined &&
    first.series === second.series &&
    first.index === second.index
  );
}

/** Where the ring sits on screen: a circle around a point, or a frame just outside a bar. */
function computeRingShape(mark: HoverMark): {
  readonly kind: 'point' | 'bar';
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
} {
  if (mark.box === undefined) {
    return {
      kind: 'point',
      left: mark.x - RING_PX / 2,
      top: mark.y - RING_PX / 2,
      width: RING_PX,
      height: RING_PX
    };
  }
  const {left, top, right, bottom} = mark.box;
  return {
    kind: 'bar',
    left: left - RING_GAP_PX,
    top: top - RING_GAP_PX,
    width: right - left + RING_GAP_PX * 2,
    height: bottom - top + RING_GAP_PX * 2
  };
}
