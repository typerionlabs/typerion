/*
 * A chart's hover details, in the page's own look: what a mark says, shown beside it when a pointer
 * rests on it, when a finger taps it, and when the keyboard steps to it. A Vega chart says which mark
 * a pointer is on itself. An SVG chart's marks come from the language that drew it, and the nearest
 * one under the pointer is shown. A bar is its whole rectangle, so a pointer anywhere in it is on it.
 */

import {matchesKeyboardEvent} from '@tanstack/hotkeys';
import {PALETTE} from '@typerionlabs/ui/palette';

import {FRAME_CHORDS} from '#/frameBindings.ts';
import type {ChartPoint} from '#/schemas/chartPicks.ts';

/*
 * Types.
 */

/** A bar's rectangle on screen. */
export type HoverBox = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

/**
 * One mark: where it is on screen, and what it says, line by line. A bar also gives its rectangle, and
 * its point is where its value ends.
 */
export type HoverMark = {
  readonly x: number;
  readonly y: number;
  readonly lines: readonly string[];
  readonly box?: HoverBox;
  readonly point?: ChartPoint;
  readonly shape?: Element;
};

export type ChartHover = {
  /** Shows a mark's details at a point on screen, or hides them at once. */
  readonly show: (
    lines: readonly string[] | undefined,
    at?: {readonly x: number; readonly y: number}
  ) => void;
  /**
   * Shows the details of the mark a pointer is over, as a library's own hover reports it. A pointer
   * between marks keeps them a moment, so the next mark swaps its details in place.
   */
  readonly hover: (
    lines: readonly string[] | undefined,
    at?: {readonly x: number; readonly y: number}
  ) => void;
  readonly readStepped: () => HoverMark | undefined;
  readonly say: (message: string) => void;
  readonly dispose: () => void;
};

/*
 * Constants.
 */

/** How near, in CSS pixels, a pointer or a finger must come to a mark to show it. */
const NEAR_PX = 24;

/** The most decimals a hover gives a number, past which a number's last digits are noise. */
const MOST_DECIMALS = 6;

/** About how many ticks an axis labels, which sets how finely its numbers are read. */
const AXIS_TICKS = 5;

const DAY_MS = 86_400_000;
const DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: '2-digit',
  year: 'numeric',
  timeZone: 'UTC'
};
const MOMENT_OPTIONS: Intl.DateTimeFormatOptions = {
  ...DAY_OPTIONS,
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
};
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** A tap moves less than this, in CSS pixels, between its press and release. */
export const TAP_SLOP = 8;

/** Leaves registered notebook shortcuts for the frame's forwarding listener. */
export function checkIsFrameShortcut(event: KeyboardEvent): boolean {
  return FRAME_CHORDS.some(({chord}) => matchesKeyboardEvent(event, chord));
}

/** A name as a field is written in code, lower case with underscores, rather than as a label. */
const RAW_FIELD_NAME = /^[a-z][a-z0-9_]*$/;

/** How far the details sit from the point they describe, so the pointer never covers them. */
const OFFSET_PX = 12;

/**
 * How long the details stay while the pointer crosses a gap between marks inside the chart, such as the
 * line between two heat-map cells. A few frames is long enough to reach the next mark, which swaps its
 * details in, and short enough that a pointer resting on empty plot sees them go at once. A pointer that
 * leaves the chart hides them with no wait.
 */
const GAP_HOLD_MS = 100;

export const CHART_FOCUS_CSS = `
[data-hover-focus]:focus-visible, [data-picking]:focus-visible { outline: 2px solid light-dark(${PALETTE.light.accent}, ${PALETTE.dark.accent}); outline-offset: 2px; border-radius: 4px; }
`;

const HOVER_CSS = `
[data-hover-tip] {
  position: absolute; top: 0; left: 0; z-index: 2; pointer-events: none; max-width: 16rem;
  padding: 0.35rem 0.55rem; border-radius: 6px; font: 12px/1.4 system-ui, sans-serif;
  font-variant-numeric: tabular-nums; white-space: pre-line;
  color: light-dark(${PALETTE.light.text}, ${PALETTE.dark.text});
  background: light-dark(${PALETTE.light.surface}, ${PALETTE.dark.surface});
  border: 1px solid light-dark(${PALETTE.light.border}, ${PALETTE.dark.border});
  box-shadow: 0 2px 8px light-dark(rgb(15 21 33 / 12%), rgb(0 0 0 / 40%));
}
[data-hover-tip][hidden] { display: none; }
${CHART_FOCUS_CSS}
[data-hover-said] { position: absolute; top: 0; left: 0; margin: 0; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

/*
 * Helpers.
 */

/**
 * Shows a chart's hover details in `root`. `readMarks` lists its marks on screen, for a tap and for the
 * keyboard. `pointer` is `library` for a chart whose library says what a mouse rests on, as Vega's
 * does, or `nearest` to show the mark nearest it.
 * `name` is the chart's name, which the keyboard's focus carries.
 * @sideEffect Adds the details, a stylesheet, a focus stop and listeners to the frame.
 */
export function attachHover(
  root: HTMLElement,
  readMarks: () => readonly HoverMark[],
  pointer: 'library' | 'nearest',
  name: string
): ChartHover {
  const style = document.createElement('style');
  style.textContent = HOVER_CSS;
  document.head.append(style);
  const tip = document.createElement('div');
  tip.setAttribute('data-hover-tip', '');
  tip.hidden = true;
  // What the keyboard steps to, said to a screen reader, which can't see the details. Both sit at the
  // chart's top corner, so neither reaches past the frame's foot and makes the frame scroll a pixel,
  // which would take a swipe meant for the page.
  const said = document.createElement('p');
  said.setAttribute('data-hover-said', '');
  said.setAttribute('role', 'status');
  root.append(tip, said);
  root.tabIndex = 0;
  root.setAttribute('data-hover-focus', '');
  // The chart keeps its own name, which Vega gives its root. The keys are said as a description.
  const ownName = root.getAttribute('aria-label');
  if (ownName === null) {
    root.setAttribute('aria-label', name);
  }
  root.setAttribute('aria-description', 'Use the arrow keys to read each of its marks.');
  const state: {
    step: number;
    stepped: HoverMark | undefined;
    press: {id: number; x: number; y: number} | undefined;
    gapTimer: ReturnType<typeof setTimeout> | undefined;
  } = {step: -1, stepped: undefined, press: undefined, gapTimer: undefined};

  const cancelGap = (): void => {
    clearTimeout(state.gapTimer);
    state.gapTimer = undefined;
  };

  const show = (
    lines: readonly string[] | undefined,
    at?: {readonly x: number; readonly y: number}
  ): void => {
    cancelGap();
    if (lines === undefined || lines.length === 0 || at === undefined) {
      tip.hidden = true;
      return;
    }
    const box = root.getBoundingClientRect();
    tip.textContent = lines.join('\n');
    tip.hidden = false;
    // Beside the point, and turned back inside the chart near its right or bottom edge.
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const left =
      at.x - box.left + OFFSET_PX + width > box.width
        ? at.x - box.left - OFFSET_PX - width
        : at.x - box.left + OFFSET_PX;
    const top =
      at.y - box.top + OFFSET_PX + height > box.height
        ? at.y - box.top - OFFSET_PX - height
        : at.y - box.top + OFFSET_PX;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${Math.max(0, top)}px`;
  };

  const hover = (
    lines: readonly string[] | undefined,
    at?: {readonly x: number; readonly y: number}
  ): void => {
    const hasMark = lines !== undefined && lines.length > 0 && at !== undefined;
    if (hasMark || tip.hidden) {
      show(lines, at);
      return;
    }
    state.gapTimer ??= setTimeout(() => show(undefined), GAP_HOLD_MS);
  };

  // A point's details sit by the point, and a bar's by the pointer, as a Vega chart's do.
  const findShown = (x: number, y: number) => {
    const nearest = findNearest(readMarks(), x, y);
    return {lines: nearest?.lines, at: nearest?.box === undefined ? nearest : {x, y}};
  };

  const handleMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && pointer === 'nearest') {
      const {lines, at} = findShown(event.clientX, event.clientY);
      hover(lines, at);
    }
  };

  // A finger leaves as it lifts, so only a mouse that leaves hides what it showed, at once, whoever
  // showed it.
  const handleLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') {
      show(undefined);
    }
  };

  const handleDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' || state.press !== undefined) {
      state.press = undefined;
      return;
    }
    state.press = {id: event.pointerId, x: event.clientX, y: event.clientY};
  };

  // A tap shows the mark under the finger, and a tap elsewhere hides it.
  const handleUp = (event: PointerEvent): void => {
    const press = state.press;
    if (press?.id !== event.pointerId) {
      return;
    }
    state.press = undefined;
    if (press === undefined || Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP) {
      return;
    }
    const {lines, at} = findShown(event.clientX, event.clientY);
    show(lines, at);
  };

  const handleCancel = (): void => {
    state.press = undefined;
  };
  const handleKey = (event: KeyboardEvent): void => {
    if (checkIsFrameShortcut(event)) {
      return;
    }
    const marks = readMarks();
    const steps: Readonly<Record<string, number | 'first' | 'last'>> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
      Home: 'first',
      End: 'last'
    };
    if (event.key === 'Escape') {
      state.stepped = undefined;
      show(undefined);
      return;
    }
    const step = steps[event.key];
    if (step === undefined || marks.length === 0) {
      return;
    }
    event.preventDefault();
    const next = computeStep(state.step, step, marks.length);
    state.step = next;
    const mark = marks[next];
    state.stepped = mark;
    if (mark !== undefined) {
      show(mark.lines, mark);
      said.textContent = `${mark.lines.join(', ')}. ${next + 1} of ${marks.length}.`;
    }
  };

  const handleBlur = (): void => {
    state.stepped = undefined;
    show(undefined);
  };

  root.addEventListener('pointermove', handleMove);
  root.addEventListener('pointerleave', handleLeave);
  // Taken on the way down, since a library's own drag, as a Plotly Sankey's on its nodes, stops a press
  // before it reaches the chart.
  root.addEventListener('pointerdown', handleDown, {capture: true});
  root.addEventListener('pointerup', handleUp, {capture: true});
  root.addEventListener('pointercancel', handleCancel, {capture: true});
  root.addEventListener('keydown', handleKey);
  root.addEventListener('blur', handleBlur);

  return {
    show,
    hover,
    readStepped: () => state.stepped,
    say: message => {
      said.textContent = message;
    },
    dispose: () => {
      cancelGap();
      root.removeEventListener('pointermove', handleMove);
      root.removeEventListener('pointerleave', handleLeave);
      root.removeEventListener('pointerdown', handleDown, {capture: true});
      root.removeEventListener('pointerup', handleUp, {capture: true});
      root.removeEventListener('pointercancel', handleCancel, {capture: true});
      root.removeEventListener('keydown', handleKey);
      root.removeEventListener('blur', handleBlur);
      root.removeAttribute('tabindex');
      root.removeAttribute('data-hover-focus');
      if (ownName === null) {
        root.removeAttribute('aria-label');
      }
      root.removeAttribute('aria-description');
      tip.remove();
      said.remove();
      style.remove();
    }
  };
}

/**
 * A Vega tooltip's value as lines: each field and its value, or the text it gave. A number gets the
 * decimals its field's numbers across the chart call for, in `decimalsByField`.
 */
export function computeTooltipLines(
  value: unknown,
  decimalsByField: ReadonlyMap<string, number>
): readonly string[] | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>).map(
      ([key, entry]) => `${key}: ${formatEntry(entry, decimalsByField.get(key))}`
    );
  }
  return [formatEntry(value, undefined)];
}

/**
 * How many decimals a hover gives a field's numbers: one finer than an axis would label them, its
 * ticks about a fifth of their spread apart. A mean of highs from 2 °C to 33 °C reads 11.4, not
 * 11.425, and whole numbers stay whole. R and Python round their charts' numbers by the same rule.
 */
export function computeHoverDecimals(values: readonly number[]): number {
  const finite = values.filter(value => Number.isFinite(value));
  if (finite.length === 0) {
    return MOST_DECIMALS;
  }
  const spread = Math.max(...finite) - Math.min(...finite) || Math.max(...finite.map(Math.abs));
  if (spread === 0) {
    return 0;
  }
  return Math.min(MOST_DECIMALS, Math.max(0, -Math.floor(Math.log10(spread / AXIS_TICKS))) + 1);
}

/**
 * A number as a hover says it, rounded to `decimals`, without trailing zeros, in the reader's locale's
 * decimal mark and digits, and ungrouped, as a field holds it.
 */
export function formatHoverNumber(value: number, decimals: number | undefined): string {
  return new Intl.NumberFormat(navigator.language, {
    useGrouping: false,
    maximumFractionDigits: decimals ?? MOST_DECIMALS,
    // A value that rounds to zero reads 0, never "-0".
    signDisplay: 'negative'
  }).format(value);
}

/**
 * Days keep the two-digit day used by native charts and Vega. Moments also say their UTC time.
 * @sideEffect Caches one formatter per locale and granularity.
 */
export function formatHoverDate(at: number): string {
  const locale = navigator.language;
  const period = at % DAY_MS === 0 ? 'day' : 'moment';
  const key = `${locale}:${period}`;
  const known = dateFormats.get(key);
  if (known !== undefined) {
    return known.format(at);
  }
  const formatter = new Intl.DateTimeFormat(locale, period === 'day' ? DAY_OPTIONS : MOMENT_OPTIONS);
  dateFormats.set(key, formatter);
  return formatter.format(at);
}

/** Each field's decimals across a Vega chart's tooltips, from the numbers each field holds. */
export function computeDecimalsByField(tooltips: readonly unknown[]): ReadonlyMap<string, number> {
  const numbersByField = new Map<string, number[]>();
  for (const tooltip of tooltips) {
    if (typeof tooltip !== 'object' || tooltip === null || Array.isArray(tooltip)) {
      continue;
    }
    for (const [key, entry] of Object.entries(tooltip)) {
      if (typeof entry === 'number') {
        numbersByField.set(key, [...(numbersByField.get(key) ?? []), entry]);
      }
    }
  }
  return new Map([...numbersByField].map(([key, numbers]) => [key, computeHoverDecimals(numbers)]));
}

/**
 * A name as hover details show it, the same in every library. A raw field name, such as `country` or
 * `average_high`, reads as words, "Country" and "Average high". Anything else is the author's own label
 * and stays as written.
 */
export function computeHoverName(name: string): string {
  if (!RAW_FIELD_NAME.test(name)) {
    return name;
  }
  const words = name.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The marks nearest first along the reading order, left to right, for the keyboard to step through. */
export function sortMarks(marks: readonly HoverMark[]): readonly HoverMark[] {
  return marks.toSorted((first, second) => first.x - second.x || first.y - second.y);
}

/** The mark nearest a point on screen, within reach of a pointer or a finger, if any is. */
export function findNearest(marks: readonly HoverMark[], x: number, y: number): HoverMark | undefined {
  const near = marks
    .map(mark => ({mark, distance: computeDistance(mark, x, y)}))
    .filter(({distance}) => distance <= NEAR_PX);
  return near.toSorted((first, second) => first.distance - second.distance)[0]?.mark;
}

/** How far a point on screen is from a mark: from its point, or from its bar's edge, none inside it. */
function computeDistance(mark: HoverMark, x: number, y: number): number {
  if (mark.box === undefined) {
    return Math.hypot(mark.x - x, mark.y - y);
  }
  const {left, top, right, bottom} = mark.box;
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
}

function computeStep(current: number, step: number | 'first' | 'last', count: number): number {
  if (step === 'first') {
    return 0;
  }
  if (step === 'last') {
    return count - 1;
  }
  return current === -1 ? 0 : Math.min(count - 1, Math.max(0, current + step));
}

function formatEntry(entry: unknown, decimals: number | undefined): string {
  if (entry instanceof Date) {
    return entry.toISOString().slice(0, 10);
  }
  if (typeof entry === 'number') {
    return formatHoverNumber(entry, decimals);
  }
  return String(entry);
}
