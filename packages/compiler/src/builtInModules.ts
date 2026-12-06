import {CALENDAR_DATE_TYPE} from '@typerionlabs/format/temporal';

/*
 * Constants.
 */

const MODULE_LINE = /^declare module (['"])(.*?)\1 \{$/;

/** A value a module exports: a function, once per name across its overloads, or a constant. */
const VALUE_EXPORT_LINE = /^\s+export (?:function|const) ([A-Za-z_$][\w$]*)/;

/**
 * The built-in `typerion:` modules' types, as cells see them, in one declaration file's text. They are the
 * contract the runtime implements: its per-cell prelude gives each module's values. A scheme rather than
 * a bare name keeps every npm package reachable from a cell. `INKS` lists the ink names as literal types,
 * since the runtime that draws them is a package of its own.
 */
export const BUILT_IN_MODULE_TYPES = `declare module 'typerion:signal' {
  /** A value that can change. Read it with \`get()\`. */
  export type Signal<T> = {readonly get: () => T};
  export type StateSignal<T> = Signal<T> & {readonly set: (value: T) => void};
  type SignalOptions<T> = {readonly equals?: (a: T, b: T) => boolean};
  /** A signal this cell owns. Reading it at the top level of another cell re-runs that cell when it changes. */
  export function signal<T>(initial: T, options?: SignalOptions<T>): StateSignal<T>;
  /** A signal derived from others, recomputed when they change and something reads it. */
  export function computed<T>(compute: () => T, options?: SignalOptions<T>): Signal<T>;
  /**
   * Runs now and again whenever a signal it read changes, in place, without re-running the cell. Returns
   * a function that stops it. It may return a cleanup to run before the next time.
   */
  export function effect(run: () => void | (() => void)): () => void;
  /** Reads signals without subscribing the surrounding effect. */
  export function untrack<T>(read: () => T): T;
}

declare module 'typerion:input' {
  import type {Signal, StateSignal} from 'typerion:signal';
  export type SliderOptions = {
    readonly min: number;
    readonly max: number;
    /** The default a reader starts from. Moving the slider never edits the source. */
    readonly value: number;
    readonly step?: number;
    /** A UCUM code, such as \`K\` or \`m/s\`, shown beside the value. */
    readonly unit?: string;
    /** Shown beside the control. Defaults to the name the slider is exported as. */
    readonly label?: string;
    /**
     * \`log\` spreads a range spanning orders of magnitude evenly across the slider. Without a \`step\`,
     * its values have two significant figures.
     */
    readonly scale?: 'linear' | 'log';
    /**
     * Puts \`max\` at the left end and \`min\` at the right, so the slider runs the way a chart beside it
     * does whose axis runs high to low, as a star chart's temperature does. Dragging and the arrow keys
     * follow the track as drawn.
     */
    readonly reverse?: boolean;
  };
  /**
   * A number the reader sets with a slider the notebook renders beside this cell, or types: its value
   * beside the track is a box. A value outside \`min\` to \`max\` is an error.
   */
  export function slider(options: SliderOptions): StateSignal<number>;
  export type RangeSliderOptions = Omit<SliderOptions, 'value'> & {
    /** The pair a reader starts from, low then high. */
    readonly value: readonly [number, number];
  };
  /**
   * A pair, low then high, the reader sets with a slider of two thumbs, or types into its two boxes.
   * A thumb moved past the other takes its place, so the pair always reads low then high.
   */
  export function slider(options: RangeSliderOptions): StateSignal<readonly [number, number]>;
  export type NumberOptions = {
    /** The default a reader starts from. */
    readonly value: number;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    /** A UCUM code, such as \`K\` or \`m/s\`, shown beside the value. */
    readonly unit?: string;
    readonly label?: string;
  };
  /** A number the reader types, for a value with no sensible range. A typed value stays in bounds. */
  export function number(options: NumberOptions): StateSignal<number>;
  export type TextOptions = {
    /** The default a reader starts from. */
    readonly value: string;
    /** How many lines the box shows. One, the default, is a single line. */
    readonly lines?: number;
    /** Shown faintly while the box is empty. */
    readonly placeholder?: string;
    readonly label?: string;
  };
  /** Text the reader types into a box the notebook renders beside this cell. */
  export function text(options: TextOptions): StateSignal<string>;
  /** A day as an ISO date, \`'2026-10-29'\`, or a \`Date\`, read as its day in UTC. */
  export type Day = Date | \`\${number}-\${number}-\${number}\`;
  export type DateOptions = {
    /** The default a reader starts from. */
    readonly value: Day;
    readonly min?: Day;
    readonly max?: Day;
    readonly label?: string;
  };
  export type DateRangeOptions = Omit<DateOptions, 'value'> & {
    /** The default range, start then end. */
    readonly value: readonly [Day, Day];
  };
  /**
   * A day the reader types or picks from a calendar, as a \`Date\` at midnight UTC, as a data cell's
   * dates and a query's are, so it compares with them directly.
   */
  export function date(options: DateOptions): Omit<StateSignal<Date>, 'get'> & Signal<${CALENDAR_DATE_TYPE}>;
  /**
   * Two days the reader picks from one calendar, a first click for the start and a second for the end,
   * as a pair that always reads start then end.
   */
  export function date(options: DateRangeOptions): Omit<StateSignal<readonly [Date, Date]>, 'get'> & Signal<readonly [${CALENDAR_DATE_TYPE}, ${CALENDAR_DATE_TYPE}]>;
  /** A time on the clock to the minute, \`'2026-10-29T09:00'\`, or a \`Date\`, an instant. */
  export type DateTime = Date | \`\${number}-\${number}-\${number}T\${number}:\${number}\`;
  export type DateTimeOptions = {
    /** The default a reader starts from, read on the zone's clock. */
    readonly value: DateTime;
    /**
     * A fixed zone, such as \`'Europe/London'\`, which the field names. Without one, the time is on the
     * reader's own clock, so 9:00 is nine in the morning wherever they are.
     */
    readonly timeZone?: string;
    readonly label?: string;
  };
  /** A date and time the reader types or picks, to the minute, as the \`Date\` it names in its zone. */
  export function datetime(options: DateTimeOptions): StateSignal<Date>;
  export type ColorOptions = {
    /** The default, as six hex digits, \`'#4682b4'\`. */
    readonly value: \`#\${string}\`;
    readonly label?: string;
  };
  /** A color the reader picks, as lowercase hex, \`'#4682b4'\`, which a chart or a style takes as it is. */
  export function color(options: ColorOptions): StateSignal<\`#\${string}\`>;
  export type FileOptions = {
    /** The types the picker offers, as extensions such as \`.csv\` or MIME types such as \`image/*\`. */
    readonly accept?: readonly string[];
    readonly label?: string;
  };
  /**
   * A file input's value. \`get\` gives what the reader chose, and a cell that reads it while nothing
   * is chosen waits for a file. \`isEmpty\` tells without waiting, for a fallback.
   */
  export type FileSignal<T> = Signal<T> & {readonly isEmpty: boolean};
  /**
   * A file the reader chooses from their device, or drops, which never leaves their browser. Read it
   * with the browser's own \`File\` methods, such as \`text()\`.
   */
  export function file(options?: FileOptions & {readonly multiple?: false}): FileSignal<File>;
  /** Several files the reader chooses at once, in the order they chose them. */
  export function file(options: FileOptions & {readonly multiple: true}): FileSignal<readonly File[]>;
  export type PlayOptions = {
    /** Seconds. The clock stops here, or starts over when \`loop\` is set. */
    readonly duration?: number;
    readonly loop?: boolean;
    readonly autoplay?: boolean;
    readonly label?: string;
  };
  /**
   * Seconds elapsed while playing. Code may stop it: the clock pauses and returns to zero, so a scene
   * that adds it to a slider is back at the slider's own value, and the notebook's button follows.
   * Code may also pause it where it is, as a scene that reaches its own end does. Play then starts
   * the scene again.
   */
  export type Clock = StateSignal<number> & {readonly stop: () => void; readonly pause: () => void};
  /** A clock, with play and restart buttons the notebook renders beside this cell. */
  export function play(options?: PlayOptions): Clock;
  /** The icons the notebook can draw beside a label. The host draws them, so they match everywhere. */
  export type IconName = 'play' | 'pause' | 'restart';
  export type ChoiceOptions<T extends string> = {
    /** The choices, in order. A bare string is its own label. An \`icon\` is drawn before the label. */
    readonly options: readonly (T | {readonly value: T; readonly label: string; readonly icon?: IconName})[];
    /** The default a reader starts from. */
    readonly value: T;
    readonly label?: string;
  };
  /**
   * One of a few named options, which the reader picks from a segmented control the notebook renders
   * beside this cell. Code may pick too, by setting the signal, and the control follows.
   */
  export function choice<T extends string>(options: ChoiceOptions<T>): StateSignal<T>;
  export type MultiselectOptions<T extends string> = {
    /** The options, in order. A bare string is its own label. An \`icon\` is drawn before the label. */
    readonly options: readonly (T | {readonly value: T; readonly label: string; readonly icon?: IconName})[];
    /** The options picked at the start. Empty picks none. */
    readonly value: readonly T[];
    readonly label?: string;
  };
  /**
   * Any number of a few named options, each turned on or off by itself, as pills the notebook renders
   * beside this cell. The picks come in the options' order, and none is a valid answer. Code may pick
   * too, by setting the signal, and the control follows.
   */
  export function multiselect<T extends string>(options: MultiselectOptions<T>): StateSignal<readonly T[]>;
  export type ToggleOptions = {
    /** The default a reader starts from. */
    readonly value: boolean;
    readonly label?: string;
  };
  /** On or off, which the reader flips with a switch the notebook renders beside this cell. */
  export function toggle(options: ToggleOptions): StateSignal<boolean>;
  export type ButtonOptions = {
    /** The words on the button. */
    readonly label: string;
  };
  /**
   * How many times the reader has pressed a button the notebook renders beside this cell, from 0.
   * Code that reads it runs again on each press. It runs once at 0 too, before any press, so an
   * action that must wait for one checks for a count above 0.
   */
  export function button(options: ButtonOptions): Signal<number>;
}

declare module 'typerion:view' {
  import type {Signal} from 'typerion:signal';
  import type {Displayable} from 'typerion:text';
  /** The root element of this cell's HTML view. */
  export const view: HTMLElement;
  /** Whether this cell is on screen. An animation that reads it stops while scrolled away. */
  export const visible: Signal<boolean>;
  export type Theme = 'light' | 'dark';
  /** The page's theme, as the reader's toggle or system resolves it. A cell that reads it at the top level re-runs when it flips. */
  export const theme: Signal<Theme>;
  /** Whether the reader asked for less motion. A clock marked \`autoplay\` then waits to be pressed, and a scene can hold still. */
  export const reducedMotion: Signal<boolean>;
  export type ViewSize = {readonly width: number; readonly height: number; readonly pixelRatio: number};
  /** The view's CSS size and bounded backing-store density, kept current as the frame resizes. */
  export const size: Signal<ViewSize>;
  /**
   * The caption the notebook shows under this cell's view, as page text that wraps and can be read
   * aloud. A signal keeps it current. Each call replaces the last.
   */
  export function caption(text: Displayable | Signal<Displayable>): void;
  /**
   * The view's live words, which the notebook shows with the view as page text that can be read aloud:
   * what the picture is saying right now, where the caption says what the picture is. Newlines make
   * lines. A signal keeps it current. Each call replaces the last.
   */
  export function readout(text: Displayable | Signal<Displayable>): void;
  /**
   * The inks a view draws with, resolved for the theme so each stays legible and distinct in light and
   * dark. Any element in the view takes one as \`data-ink\`, and \`legend\` and \`Scene.color\` take the
   * same names, so a legend and the drawing under it cannot disagree. The list is the source of the
   * names, so code that loops over it and code typed with \`InkName\` agree as the theme grows.
   */
  export const INKS: readonly ['grey', 'blue', 'orange', 'green', 'red', 'violet'];
  export type InkName = (typeof INKS)[number];
  /**
   * One drawing of the canvas. The context is scaled so that \`width\` by \`height\`, the shell's
   * \`<canvas width height>\`, fills the canvas at the screen's density, and it is already cleared. Each drawing starts
   * from the canvas's default settings, whatever the last one left set.
   */
  export type Scene = {
    readonly context: CanvasRenderingContext2D;
    readonly width: number;
    readonly height: number;
    /** The view's text color, and the page behind it, as the theme resolves them. */
    readonly ink: string;
    readonly paper: string;
    readonly color: (name: InkName) => string;
  };
  /** The canvas a cell draws on: its size in drawing units, and where a pointer lands in them. */
  export type Canvas = {
    readonly width: number;
    readonly height: number;
    readonly locate: (pointer: {readonly clientX: number; readonly clientY: number}) => {
      readonly x: number;
      readonly y: number;
    };
  };
  /**
   * Draws this cell's \`<canvas data-view>\`. \`draw\` runs now and again whenever a signal it read
   * changes, the frame resizes, or the theme flips, on a canvas kept sharp for the screen. Each call
   * replaces the last.
   */
  export function canvas(draw: (scene: Scene) => void): Canvas;
  export type LegendEntry = {readonly ink: InkName; readonly label: string};
  /** A legend under the view's element, one swatch and label per entry. Each call replaces the last. */
  export function legend(entries: readonly LegendEntry[]): void;
  /** A Vega-Lite spec, with an optional \`$schema\` for the pinned version. */
  export type ChartSpec = {readonly [key: string]: unknown} & (
    | {readonly $schema: string}
    | ({readonly $schema?: string} & (
        | {readonly layer: unknown}
        | {readonly concat: unknown}
        | {readonly hconcat: unknown}
        | {readonly vconcat: unknown}
        | {readonly facet: unknown}
        | {readonly repeat: unknown}
        | {readonly spec: unknown}
        | {readonly mark: unknown}
      ) & ({readonly data: unknown} | {readonly encoding: unknown}))
  );
  /**
   * Shows an Observable Plot figure, as \`Plot.plot\` returns it, as this cell's face, with hover
   * details and "Show data" read from its marks.
   */
  export function chart(figure: SVGSVGElement | HTMLElement): void;
  /**
   * Shows a Vega-Lite chart as this cell's face, in the page's theme. A cell shows one face: a second
   * \`chart\`, \`svg\`, \`table\` or \`canvas\` is an error.
   */
  export function chart(spec: ChartSpec): void;
  /**
   * Shows an Observable Plot figure, and lets a reader pick along its axes, through the figure's own
   * scales: a number or time axis gives a range, and a band axis its categories. \`'points'\` gives the
   * rows of every mark a reader picks, as "Show data" lists them. A figure is drawn before its pick is
   * read, so its values aren't typed by its marks.
   *
   * @example export const days = chart(Plot.plot({marks}), {pick: 'xy'})
   */
  export function chart<const P extends 'x' | 'y' | 'xy' | 'points'>(
    figure: SVGSVGElement | HTMLElement,
    options: {readonly pick: P; readonly label?: string}
  ): Signal<
    P extends 'points'
      ? PointsPick<Readonly<Record<string, PlotPickValue>>>
      : P extends 'xy'
        ? PickXY<PlotPickValue, PlotPickValue>
        : Pick<PlotPickValue>
  >;
  /** A value along a Plot figure's axis: a number, a date, or a category. */
  export type PlotPickValue = number | Date | string;
  /**
   * What a reader picks from a chart: along its x or y axis, both, its legend's categories, one mark,
   * or any number of marks.
   */
  export type PickOption = 'x' | 'y' | 'xy' | 'color' | 'point' | 'points';
  /**
   * What a reader picked along one axis or a legend, in the data's own units. Nothing picked means
   * everything, so \`contains\` keeps every row until the reader narrows it.
   */
  export type Pick<T> = {
    /** True once the reader has picked. Until then the pick is everything. */
    readonly isPicked: boolean;
    /** On a number or time axis, low then high: the axis's whole extent until the reader picks. */
    readonly range: readonly [T, T] | undefined;
    /** On a category axis or a legend, the picked categories: all of them until the reader picks. */
    readonly categories: readonly T[] | undefined;
    /** Whether a value lies in the pick: in the range, ends included, or among the categories. */
    contains(value: T): boolean;
  };
  /** What a reader picked along both axes of a chart. */
  export type PickXY<X, Y> = {
    readonly isPicked: boolean;
    readonly x: Pick<X>;
    readonly y: Pick<Y>;
    contains(x: X, y: Y): boolean;
  };
  /**
   * The one mark a reader picked, by a click, a tap, or Enter on the mark the arrow keys reach. Nothing
   * picked is no mark, so \`row\` and \`x\` are \`undefined\`, and \`contains\` keeps no row, until a
   * reader picks one.
   */
  export type PointPick<Row, X> = {
    /** True once the reader has picked a mark. */
    readonly isPicked: boolean;
    /** The picked mark's row, as the spec's data hold it. */
    readonly row: Row | undefined;
    /** The picked mark's value along x, as its row holds it. */
    readonly x: X | undefined;
    /** Whether a value is the picked mark's x. False for every value until a pick. */
    contains(value: X): boolean;
  };
  /**
   * The marks a reader picked, each by a click, a tap, or Enter on the mark the arrow keys reach. A
   * second click on a picked mark lets it go. Nothing picked is no marks, so \`rows\` is empty until a
   * reader picks one.
   */
  export type PointsPick<Row> = {
    /** True once the reader has picked a mark. */
    readonly isPicked: boolean;
    /** The picked marks' rows, as the spec's data hold them, in the data's order. */
    readonly rows: readonly Row[];
  };
  type PickRow<S> = S extends {readonly data: {readonly values: readonly (infer R)[]}}
    ? R
    : Readonly<Record<string, unknown>>;
  /** The picked mark's x, as its row holds it: the field the spec's \`x\` encodes. */
  type PickPointX<S> =
    PickEncoding<S, 'x'> extends {readonly field: infer F extends string} ? PickField<S, F> : unknown;
  type PickEncoding<S, C extends string> = S extends {readonly encoding: {readonly [K in C]: infer E}}
    ? E
    : S extends {readonly layer: readonly (infer L)[]}
      ? L extends {readonly encoding: {readonly [K in C]: infer E}}
        ? E
        : never
      : never;
  type PickField<S, F extends string> = S extends {readonly data: {readonly values: readonly (infer R)[]}}
    ? R extends {readonly [K in F]: infer V}
      ? V
      : string | number
    : string | number;
  type PickEncodedValue<S, E> = E extends {readonly type: 'quantitative'}
    ? number
    : E extends {readonly type: 'temporal'}
      ? Date
      : E extends {readonly field: infer F extends string}
        ? PickField<S, F>
        : string | number;
  /** The values along a channel, read from the spec's encoding: a number, a \`Date\`, or a category. */
  type PickValueOf<S, C extends string> = [PickEncoding<S, C>] extends [never]
    ? number | Date | string
    : PickEncodedValue<S, PickEncoding<S, C>>;
  type Picked<S, P extends PickOption> = P extends 'point'
    ? PointPick<PickRow<S>, PickPointX<S>>
    : P extends 'points'
      ? PointsPick<PickRow<S>>
      : P extends 'xy'
        ? PickXY<PickValueOf<S, 'x'>, PickValueOf<S, 'y'>>
        : Pick<PickValueOf<S, Exclude<P, 'point' | 'points'>>>;
  /**
   * Shows a Vega-Lite chart, and lets a reader pick from it: a drag across the chart, or the control
   * under it for each axis. Returns what they picked, typed by the spec's encoding. A number or time
   * axis gives a range, a category axis or the legend gives categories, \`'point'\` gives the one
   * mark a reader clicks, taps or picks by keyboard, and \`'points'\` the rows of every mark they pick
   * that way. A cell that reads it at the top level runs again
   * with each pick.
   *
   * @example export const days = chart(spec, {pick: 'x'})
   */
  export function chart<const S extends ChartSpec, const P extends PickOption>(
    spec: S,
    options: {readonly pick: P; readonly label?: string}
  ): Signal<Picked<S, P>>;
  /** Shows an SVG document as this cell's face. \`data-ink\` on an element colors it from the theme. */
  export function svg(markup: string): void;
  /** One row of a table: a column name to its value. */
  export type TableRow = Readonly<Record<string, unknown>>;
  /** Shows rows as this cell's face: a table, a column per key, that a reader can sort, filter and page. */
  export function table(rows: readonly TableRow[]): void;
  /**
   * How a reader picks rows from a table.
   *
   * - \`select\`: \`'many'\` for any number of rows, with a checkbox on each, or \`'one'\` for a single row,
   *   with a radio button on each.
   * - \`key\`: the column that names each row, such as \`'name'\`. A pick stays on its row while the rows
   *   change, and a row the new rows lack drops out. Without a key, a row is known by all of its values.
   *   Each row needs its own key.
   */
  export type TableSelectOptions<R extends TableRow, Mode extends 'one' | 'many'> = {
    readonly select: Mode;
    readonly key?: keyof R & string;
  };
  /** The picked rows of a table of many picks, or the picked row of a table of one. */
  export type TableSelected<R extends TableRow, Mode extends 'one' | 'many'> = Mode extends 'one'
    ? R | undefined
    : readonly R[];
  /**
   * Shows rows as this cell's face, and lets a reader pick from them. With \`select: 'many'\` it returns
   * the picked rows, typed as \`rows\` are and in their order, or an empty array while none is picked.
   * With \`select: 'one'\` it returns the picked row, or \`undefined\`. A cell that reads it at the top
   * level runs again with each pick.
   *
   * @example export const picked = table(planets, {select: 'many', key: 'name'})
   */
  export function table<R extends TableRow, Mode extends 'one' | 'many'>(
    rows: readonly R[],
    options: TableSelectOptions<R, Mode>
  ): Signal<TableSelected<R, Mode>>;
}

${computeReactModuleTypes('typerion:react', 'react')}

declare module 'typerion:text' {
  import type {Signal} from 'typerion:signal';
  export type Displayable = string | number | bigint | boolean | Date | undefined | null;
  /**
   * A value typed \`unknown\`, such as one from Python, R, SQL or Lua whose type the checker can't know,
   * is shown as it arrives, so only a value known to be unshowable is refused.
   */
  type Shown<Value> = unknown extends Value ? Value : Displayable | Signal<Displayable>;
  /** How a text cell shows its \`\${…}\` values. A signal shows its current value and follows it. */
  export function display<const Values extends readonly unknown[]>(
    ...values: {readonly [Index in keyof Values]: Shown<Values[Index]>}
  ): void;
}

declare module 'typerion:sql' {
  /**
   * Runs a SQL cell's query in DuckDB, with each of \`tables\` as the table of that name and each of
   * \`parameters\` bound to the parameter of that name, and resolves with its result, a row each. A
   * SQL cell compiles to a call of it.
   */
  export function query(
    sql: string,
    tables: Readonly<Record<string, unknown>>,
    parameters: Readonly<Record<string, unknown>>
  ): Promise<readonly Readonly<Record<string, unknown>>[]>;
}
`;

/*
 * Helpers.
 */

export function computeReactModuleTypes(moduleSpecifier: string, reactSpecifier: string): string {
  return `declare module ${JSON.stringify(moduleSpecifier)} {
  import type {ReactNode} from ${JSON.stringify(reactSpecifier)};
  import type {Signal} from 'typerion:signal';
  /**
   * A signal's current value inside a component, which renders again when the signal changes. The cell
   * does not run again, so the rest of the tree keeps its state.
   */
  export function useSignal<T>(signal: Signal<T>): T;
  /**
   * Renders \`node\` into this cell's view. Each call replaces the last, and the tree unmounts when the
   * cell runs again.
   */
  export function mount(node: ReactNode): void;
}`;
}

/**
 * The values each built-in module exports, by its specifier, which the runtime must give exactly. Types
 * are left out, since they leave nothing at run time.
 */
export function listBuiltInExports(): Readonly<Record<string, readonly string[]>> {
  const exportsByModule = new Map<string, Set<string>>();
  const current: {names: Set<string> | undefined} = {names: undefined};
  for (const line of BUILT_IN_MODULE_TYPES.split('\n')) {
    const specifier = MODULE_LINE.exec(line)?.[2];
    if (specifier !== undefined) {
      current.names = new Set();
      exportsByModule.set(specifier, current.names);
      continue;
    }
    const name = VALUE_EXPORT_LINE.exec(line)?.[1];
    if (name !== undefined) {
      current.names?.add(name);
    }
  }
  return Object.fromEntries([...exportsByModule].map(([specifier, names]) => [specifier, [...names]]));
}
