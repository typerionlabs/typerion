import type {
  ChartCategory,
  ChartPickAxis,
  ChartPickPart,
  ControlDescriptor,
  ControlValue
} from '@typerionlabs/runtime';
import {
  checkIsRecordedFile,
  computeBinWidth,
  computeSnappedBinRange,
  formatAxisValue,
  formatPick
} from '@typerionlabs/runtime';
import {
  ChoicePills,
  ColorPicker,
  ControlHead,
  ControlSelect,
  ControlSwitch,
  ControlTextAreaField,
  ControlTextField,
  DatePicker,
  DateRangePicker,
  DateTimePicker,
  ExactNumberField,
  FileField,
  MultiChoicePills,
  NativeButton,
  NativeIconButton,
  pauseGlyph,
  playGlyph,
  RangeSlider,
  restartGlyph,
  Slider
} from '@typerionlabs/ui';
import type {Glyph, PillOption} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';
import type {ComponentType} from 'react';

import {CELL_CONTROLS} from '#/lib/controlAnchors.ts';
import {describeChosenFilesRefusal} from '#/readerFileRefusal.ts';
import {readReaderLocale} from '#/tableState.ts';
import {css, cx} from '#styled-system/css/index.js';
import {visuallyHidden} from '#styled-system/patterns/index.js';
import {controlGrid, controlHead} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

type Change = (value: ControlValue) => void;

type KindOf<Kind extends ControlDescriptor['kind']> = Extract<ControlDescriptor, {kind: Kind}>;

/** How many of the grid's columns a control takes: `row` is a line of its own. */
type ControlSpan = 'one' | 'two' | 'three' | 'row';

/** `name` is the control's own label, or one naming its cell when the author gave none. */
type ControlViewProps<Descriptor extends ControlDescriptor> = {
  control: Descriptor;
  name: string;
  onChange: Change;
};

type PickTwinProps<Axis extends ChartPickAxis = ChartPickAxis> = {
  readonly axis: Axis;
  readonly part: ChartPickPart;
  readonly onPick: (part: ChartPickPart) => void;
};

/*
 * Constants.
 */

/** Past this many options, a choice is a menu rather than pills. */
const MAX_PILLS = 6;

/** How long typing pauses before a text control's cell hears it. */
const TEXT_SETTLE_MS = 300;

const PICK_STEPS = 100;
const MOST_PICK_PILLS = 8;
const MAX_CATEGORY_PILLS = 200;
const DAY_MS = 86_400_000;

/** What a control without a label is called, beside its cell's name. */
const FALLBACK_NAMES: Readonly<Record<ControlDescriptor['kind'], string>> = {
  number: 'Number',
  text: 'Text',
  choice: 'Choice',
  multiselect: 'Options',
  toggle: 'Toggle',
  button: 'Button',
  play: 'Clock',
  slider: 'Slider',
  range: 'Range',
  date: 'Date',
  dateRange: 'Dates',
  datetime: 'Time',
  color: 'Color',
  file: 'File',
  chartPick: 'Chart pick'
};

/** The glyph for each icon an author may name beside an option. */
const OPTION_GLYPHS: Readonly<Record<NonNullable<KindOf<'choice'>['options'][number]['icon']>, Glyph>> = {
  play: playGlyph,
  pause: pauseGlyph,
  restart: restartGlyph
};

/**
 * A field takes one column. A track, a range of days, a day and time and a file's drop zone need the
 * length of two, and a few lines of text more where the grid has room. A set of pills takes the columns
 * its words need, and a chart's several picks are a set of controls of their own.
 */
const CONTROL_SPANS: Readonly<
  Record<Exclude<ControlDescriptor['kind'], 'choice' | 'multiselect' | 'chartPick'>, ControlSpan>
> = {
  number: 'one',
  text: 'one',
  toggle: 'one',
  button: 'one',
  play: 'one',
  slider: 'two',
  range: 'two',
  date: 'one',
  dateRange: 'two',
  datetime: 'two',
  color: 'one',
  file: 'two'
};

/**
 * How many characters of pills' words fit one and two columns, with each pill's padding and the gap
 * after it counted as `PILL_ROOM` characters more. Pills past two columns' worth take three.
 */
const PILL_ROOM = 4;
const PILL_COLUMNS = {one: 26, two: 56} as const;

const CONTROL_VIEWS: {
  readonly [Kind in ControlDescriptor['kind']]: ComponentType<ControlViewProps<KindOf<Kind>>>;
} = {
  number: NumberControl,
  text: TextControl,
  choice: ChoiceControl,
  multiselect: MultiselectControl,
  toggle: ToggleControl,
  button: ButtonControl,
  play: PlayControl,
  slider: SliderControl,
  range: RangeControl,
  date: DateControl,
  dateRange: DateRangeControl,
  datetime: DateTimeControl,
  color: ColorControl,
  file: FileControl,
  chartPick: ChartPickControl
};

/*
 * Components.
 */

/**
 * The controls a cell drew, on the design system's control grid, each sending a reader's move back to
 * the runtime through `onChange`.
 */
export function CellControls({
  cellName,
  controls,
  onChange
}: {
  cellName: string;
  controls: readonly ControlDescriptor[];
  onChange: (controlId: number, value: ControlValue) => void;
}) {
  const visible = controls.filter(
    control =>
      control.kind !== 'chartPick' ||
      control.axes.some(axis => axis.kind !== 'point' && axis.kind !== 'points')
  );
  if (visible.length === 0) {
    return undefined;
  }
  return (
    <ul className={controlGrid().root} aria-label={`Controls of cell ${cellName}`} {...CELL_CONTROLS}>
      {visible.map(control => {
        const place = control.kind === 'button' ? namelessItem : undefined;
        return (
          <li key={control.id} className={cx(controlGrid({span: computeControlSpan(control)}).item, place)}>
            <Control cellName={cellName} control={control} onChange={value => onChange(control.id, value)} />
          </li>
        );
      })}
    </ul>
  );
}

function Control({
  cellName,
  control,
  onChange
}: {
  cellName: string;
  control: ControlDescriptor;
  onChange: Change;
}) {
  // The record holds each kind's own view, so the view takes the descriptor of its kind.
  const View = CONTROL_VIEWS[control.kind] as ComponentType<ControlViewProps<ControlDescriptor>>;
  const name = control.label ?? `${FALLBACK_NAMES[control.kind]} of cell ${cellName}`;
  return <View control={control} name={name} onChange={onChange} />;
}

function NumberControl({control, name, onChange}: ControlViewProps<KindOf<'number'>>) {
  return (
    <ExactNumberField
      label={name}
      value={control.value}
      minValue={control.min}
      maxValue={control.max}
      onChange={onChange}
    />
  );
}

/**
 * Text typed into a box, one line or several. The cell hears it once typing pauses, and at once when
 * the box loses focus, so a sentence runs the cell once rather than once a letter. While the box has
 * focus or a draft not yet sent, the draft is what it shows, so a run that ends meanwhile never takes
 * the reader's words away.
 */
function TextControl({control, name, onChange}: ControlViewProps<KindOf<'text'>>) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const send = (text: string): void => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (text !== control.value) {
      onChange(text);
    }
  };
  const write = (text: string): void => {
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send(text), TEXT_SETTLE_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    // Focus and blur reach this box from the field inside it.
    <div
      onBlur={() => {
        if (draft !== undefined) {
          send(draft);
          setDraft(undefined);
        }
      }}
    >
      {control.lines > 1 ? (
        <ControlTextAreaField
          label={name}
          value={draft ?? control.value}
          rows={control.lines}
          autoComplete="off"
          onChange={write}
        />
      ) : (
        <ControlTextField label={name} value={draft ?? control.value} autoComplete="off" onChange={write} />
      )}
    </div>
  );
}

/**
 * A choice is pills, one per option, wrapping onto a second line on a narrow phone, and a menu once there
 * are more than a handful, where a wrapped row would be a wall of pills. The form follows the count
 * alone, so a control looks the same on every screen.
 */
function ChoiceControl({control, name, onChange}: ControlViewProps<KindOf<'choice'>>) {
  const options = readOptions(control.options);
  if (options.length > MAX_PILLS) {
    return <ControlSelect label={name} value={control.value} options={options} onChange={onChange} />;
  }
  return <ChoicePills label={name} options={options} value={control.value} onChange={onChange} />;
}

function ToggleControl({control, name, onChange}: ControlViewProps<KindOf<'toggle'>>) {
  return <ControlSwitch label={name} isSelected={control.value} onChange={onChange} />;
}

/** It sends the next count rather than the press, so the runtime never counts a press twice. */
function ButtonControl({control, onChange}: ControlViewProps<KindOf<'button'>>) {
  return (
    <NativeButton size="sm" onPress={() => onChange(control.value + 1)}>
      {control.label}
    </NativeButton>
  );
}

/** Each option turns on and off by itself. The picks go back in the options' order. */
function MultiselectControl({control, name, onChange}: ControlViewProps<KindOf<'multiselect'>>) {
  const options = readOptions(control.options);
  return (
    <MultiChoicePills
      label={name}
      options={options}
      value={control.value}
      onChange={picks => onChange([...picks])}
    />
  );
}

/**
 * A clock's play or pause, and a restart that goes back to the beginning and leaves the clock playing or
 * paused as it was, so a paused reader can look at the first frame before it moves. Play and pause are
 * the glyphs every player shows, and their names say the clock's.
 */
function PlayControl({control, name, onChange}: ControlViewProps<KindOf<'play'>>) {
  const verb = control.isPlaying ? 'Pause' : 'Play';
  return (
    <div className={controlHead().stack}>
      {control.label !== undefined && (
        <ControlHead name={<span className={controlHead().name}>{control.label}</span>} />
      )}
      <div className={transport} role="group" aria-label={name}>
        <NativeIconButton
          size="sm"
          glyph={control.isPlaying ? pauseGlyph : playGlyph}
          label={`${verb} ${name}`}
          onPress={() => onChange({isPlaying: !control.isPlaying})}
        />
        <NativeButton
          size="sm"
          glyph={restartGlyph}
          aria-label={`Restart ${name}`}
          onPress={() => onChange({isPlaying: control.isPlaying, seconds: 0})}
        >
          Restart
        </NativeButton>
      </div>
    </div>
  );
}

function SliderControl({control, name, onChange}: ControlViewProps<KindOf<'slider'>>) {
  return (
    <Slider
      label={name}
      value={control.value}
      min={control.min}
      max={control.max}
      step={control.step}
      defaultValue={control.defaultValue}
      scale={control.scale}
      isReversed={control.isReversed}
      unit={control.unit}
      onChange={onChange}
    />
  );
}

function RangeControl({control, name, onChange}: ControlViewProps<KindOf<'range'>>) {
  return (
    <RangeSlider
      label={name}
      value={control.value}
      min={control.min}
      max={control.max}
      step={control.step}
      defaultValue={control.defaultValue}
      scale={control.scale}
      isReversed={control.isReversed}
      unit={control.unit}
      onChange={value => onChange([value[0], value[1]])}
    />
  );
}

function DateControl({control, name, onChange}: ControlViewProps<KindOf<'date'>>) {
  return (
    <DatePicker
      label={name}
      value={control.value}
      defaultValue={control.defaultValue}
      min={control.min}
      max={control.max}
      onChange={onChange}
    />
  );
}

function DateRangeControl({control, name, onChange}: ControlViewProps<KindOf<'dateRange'>>) {
  return (
    <DateRangePicker
      label={name}
      value={control.value}
      defaultValue={control.defaultValue}
      min={control.min}
      max={control.max}
      onChange={value => onChange([value[0], value[1]])}
    />
  );
}

/** A time as its zone's clock reads it. Without a zone, it's the reader's own. */
function DateTimeControl({control, name, onChange}: ControlViewProps<KindOf<'datetime'>>) {
  return (
    <DateTimePicker
      label={name}
      timeZone={control.timeZone}
      value={control.value}
      defaultValue={control.defaultValue}
      onChange={onChange}
    />
  );
}

function ColorControl({control, name, onChange}: ControlViewProps<KindOf<'color'>>) {
  return (
    <ColorPicker label={name} value={control.value} defaultValue={control.defaultValue} onChange={onChange} />
  );
}

function FileControl({control, name, onChange}: ControlViewProps<KindOf<'file'>>) {
  const labelId = useId();
  const revision = useRef(control.revision);
  return (
    <div className={controlHead().stack}>
      <ControlHead
        name={
          <span id={labelId} className={controlHead().name}>
            {name}
          </span>
        }
      />
      <FileField
        labelId={labelId}
        isDisabled={checkIsRecordedFile(control)}
        accept={control.accept}
        count={control.count}
        value={control.value}
        checkSelection={files => describeChosenFilesRefusal(files, readReaderLocale())}
        onChange={files => {
          revision.current = Math.max(revision.current, control.revision) + 1;
          onChange({files: [...files], key: control.key, revision: revision.current});
        }}
      />
    </div>
  );
}

function ChartPickControl({control, onChange}: ControlViewProps<KindOf<'chartPick'>>) {
  const updatePick = (index: number, part: ChartPickPart): void => {
    const pick = control.value.map((current, at) => {
      if (at === index) {
        return part;
      }
      return current;
    });
    onChange({bindingId: control.bindingId, pick});
  };
  const twins = readPickTwins(control);
  const [onlyTwin] = twins;
  if (twins.length === 1 && onlyTwin !== undefined) {
    return (
      <>
        <ChartPickTwin
          axis={onlyTwin.axis}
          part={control.value[onlyTwin.index] ?? {kind: 'all'}}
          onPick={part => updatePick(onlyTwin.index, part)}
        />
        <ChartPickAnnouncement control={control} />
      </>
    );
  }
  // A grid of its own across the row, whose columns are the outer grid's at the same width.
  return (
    <div className={controlGrid().root}>
      {twins.map(({axis, index}) => (
        <div key={axis.channel} className={controlGrid({span: computePickSpan(axis)}).item}>
          <ChartPickTwin
            axis={axis}
            part={control.value[index] ?? {kind: 'all'}}
            onPick={part => updatePick(index, part)}
          />
        </div>
      ))}
      <ChartPickAnnouncement control={control} />
    </div>
  );
}

function ChartPickTwin({axis, part, onPick}: PickTwinProps) {
  if (axis.kind === 'number') {
    return <NumberPickTwin axis={axis} part={part} onPick={onPick} />;
  }
  if (axis.kind === 'time') {
    return <TimePickTwin axis={axis} part={part} onPick={onPick} />;
  }
  if (axis.kind === 'category') {
    return <CategoryPickTwin axis={axis} part={part} onPick={onPick} />;
  }
  return undefined;
}

function NumberPickTwin({axis, part, onPick}: PickTwinProps<Extract<ChartPickAxis, {kind: 'number'}>>) {
  const span = axis.extent[1] - axis.extent[0];
  if (span === 0) {
    return (
      <ExactNumberField
        label={axis.title}
        value={axis.extent[0]}
        isDisabled
        onChange={value => onPick({kind: 'range', range: [value, value]})}
      />
    );
  }
  let binStep: number | undefined;
  if (axis.bins !== undefined) {
    binStep = computeBinWidth(axis.bins);
  }
  const step = binStep ?? 10 ** Math.floor(Math.log10(span / PICK_STEPS));
  const value = part.kind === 'range' ? part.range : axis.extent;
  return (
    <RangeSlider
      label={axis.title}
      value={value}
      defaultValue={axis.extent}
      min={axis.extent[0]}
      max={axis.extent[1]}
      step={step}
      onChange={range => {
        if (axis.bins === undefined) {
          onPick({kind: 'range', range});
          return;
        }
        onPick(computeSnappedBinRange(axis.bins, range[0], range[1]));
      }}
    />
  );
}

function TimePickTwin({axis, part, onPick}: PickTwinProps<Extract<ChartPickAxis, {kind: 'time'}>>) {
  const extent = [toIsoDay(axis.extent[0]), toIsoDay(axis.extent[1])] as const;
  let value: readonly string[] = extent;
  if (part.kind === 'range') {
    value = part.range.map(toIsoDay);
  }
  return (
    <DateRangePicker
      label={axis.title}
      value={[value[0] ?? extent[0], value[1] ?? extent[1]]}
      defaultValue={extent}
      min={extent[0]}
      max={extent[1]}
      onChange={days => {
        let end = Date.parse(days[1]);
        if (!axis.isDays) {
          end += DAY_MS - 1;
        }
        onPick({
          kind: 'range',
          range: [Math.max(axis.extent[0], Date.parse(days[0])), Math.min(axis.extent[1], end)]
        });
      }}
    />
  );
}

function CategoryPickTwin({axis, part, onPick}: PickTwinProps<Extract<ChartPickAxis, {kind: 'category'}>>) {
  if (axis.isOrdered) {
    const numbers = readNumberCategories(axis.categories);
    if (numbers !== undefined && numbers.length > MOST_PICK_PILLS) {
      return <CategoryRangePickTwin axis={axis} part={part} onPick={onPick} numbers={numbers} />;
    }
  }
  if (axis.categories.length > MAX_CATEGORY_PILLS) {
    return <LargeCategoryPickTwin axis={axis} part={part} onPick={onPick} />;
  }
  const selectedValues: string[] = [];
  if (part.kind === 'categories') {
    for (const category of part.categories) {
      selectedValues.push(computeCategoryKey(category));
    }
  }
  return (
    <MultiChoicePills
      label={axis.title}
      options={axis.categories.map((category, index) => ({
        value: computeCategoryKey(category),
        label: formatAxisValue(axis, category, readReaderLocale()),
        swatch: axis.colors?.[index]
      }))}
      value={selectedValues}
      onChange={values => {
        if (values.length === 0) {
          onPick({kind: 'all'});
          return;
        }
        const selected = new Set(values);
        onPick({
          kind: 'categories',
          categories: axis.categories.filter(category => selected.has(computeCategoryKey(category)))
        });
      }}
    />
  );
}

function LargeCategoryPickTwin({axis}: PickTwinProps<Extract<ChartPickAxis, {kind: 'category'}>>) {
  return (
    <div className={controlHead().stack}>
      <ControlHead name={<span className={controlHead().name}>{axis.title}</span>} />
      <p className={pickNotice} role="note">
        Too many categories to list. Pick them on the chart.
      </p>
    </div>
  );
}

function CategoryRangePickTwin({
  axis,
  part,
  onPick,
  numbers
}: PickTwinProps<Extract<ChartPickAxis, {kind: 'category'}>> & {readonly numbers: readonly number[]}) {
  const minimum = numbers[0] ?? 0;
  const maximum = numbers.at(-1) ?? minimum;
  let selected: readonly number[] | undefined;
  if (part.kind === 'categories') {
    selected = readNumberCategories(part.categories);
  }
  const range = [selected?.[0] ?? minimum, selected?.at(-1) ?? maximum] as const;
  const step = computeCategoryStep(numbers);
  return (
    <RangeSlider
      label={axis.title}
      value={range}
      defaultValue={[minimum, maximum]}
      min={minimum}
      max={maximum}
      step={step}
      onChange={next =>
        onPick({
          kind: 'categories',
          categories: numbers.filter(value => value >= next[0] && value <= next[1])
        })
      }
    />
  );
}

function ChartPickAnnouncement({control}: {readonly control: KindOf<'chartPick'>}) {
  const [message, setMessage] = useState('');
  const signature = JSON.stringify(control.value);
  const previous = useRef({bindingId: control.bindingId, signature});
  const text = formatPick(control.axes, control.value, readReaderLocale());
  useEffect(() => {
    const prior = previous.current;
    previous.current = {bindingId: control.bindingId, signature};
    if (prior.bindingId !== control.bindingId || prior.signature === signature) {
      return undefined;
    }
    const timer = window.setTimeout(() => setMessage(`Picked ${text}`), TEXT_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [control.bindingId, signature, text]);
  return (
    <span className={visuallyHidden()} role="status">
      {message}
    </span>
  );
}

/*
 * Styles.
 */

/** A button has no name above it, so it sits on the line of the fields beside it. */
const namelessItem = css({alignSelf: 'end'});

const transport = css({
  display: 'flex',
  gap: 'control.gap',
  // Keeps the small buttons' extended touch targets clear of each other. The grid's gap keeps them
  // clear of the controls above and below, so the buttons sit under their name as fields do.
  _pointerCoarse: {
    gap: 'calc(token(spacing.control.gap) + token(sizes.touchTarget) - token(sizes.control.sm))'
  }
});

const pickNotice = css({fontSize: 'note', color: 'text.muted'});

/*
 * Helpers.
 */

/** A choice of a handful of options is a set of pills, and of more a menu that takes one column. */
function computeControlSpan(control: ControlDescriptor): ControlSpan {
  if (control.kind === 'choice' || control.kind === 'multiselect') {
    return computeOptionsSpan(control);
  }
  if (control.kind === 'text' && control.lines > 1) {
    return 'three';
  }
  if (control.kind === 'chartPick') {
    // A chart's one pick takes its own control's span, and several picks a row of their own.
    const [onlyTwin, ...others] = readPickTwins(control);
    return onlyTwin !== undefined && others.length === 0 ? computePickSpan(onlyTwin.axis) : 'row';
  }
  return CONTROL_SPANS[control.kind];
}

/** A choice of more than a handful is a menu, which takes a column. Pills take what their words need. */
function computeOptionsSpan(control: KindOf<'choice' | 'multiselect'>): ControlSpan {
  if (control.kind === 'choice' && control.options.length > MAX_PILLS) {
    return 'one';
  }
  return computePillsSpan(control.options.map(option => option.label));
}

/** The columns a set of pills with these words fills, so it never leaves columns empty beside it. */
function computePillsSpan(labels: readonly string[]): ControlSpan {
  const reach = labels.reduce((total, label) => total + label.length + PILL_ROOM, 0);
  if (reach <= PILL_COLUMNS.one) {
    return 'one';
  }
  return reach <= PILL_COLUMNS.two ? 'two' : 'three';
}

/** A pick's axes the controls show, with each one's place among the pick's parts. */
function readPickTwins(
  control: KindOf<'chartPick'>
): readonly {axis: Exclude<ChartPickAxis, {kind: 'point' | 'points'}>; index: number}[] {
  // A point is picked on the chart alone.
  return control.axes.flatMap((axis, index) =>
    axis.kind === 'point' || axis.kind === 'points' ? [] : [{axis, index}]
  );
}

/** A pick's twin takes the span of the control it is: a range, a range of days, pills or a note. */
function computePickSpan(axis: Exclude<ChartPickAxis, {kind: 'point' | 'points'}>): ControlSpan {
  if (axis.kind === 'number') {
    return axis.extent[1] === axis.extent[0] ? 'one' : 'two';
  }
  if (axis.kind === 'time') {
    return 'two';
  }
  if (axis.categories.length > MAX_CATEGORY_PILLS) {
    return 'one';
  }
  const numbers = axis.isOrdered ? readNumberCategories(axis.categories) : undefined;
  if (numbers !== undefined && numbers.length > MOST_PICK_PILLS) {
    return 'two';
  }
  // The category as written, so the server and every reader's locale give it one span.
  return computePillsSpan(axis.categories.map(category => String(category)));
}

/** The options as the design system draws them, each icon an author names as its glyph. */
function readOptions(options: KindOf<'choice'>['options']): readonly PillOption[] {
  return options.map(option => ({
    value: option.value,
    label: option.label,
    icon: option.icon === undefined ? undefined : OPTION_GLYPHS[option.icon]
  }));
}

function toIsoDay(value: number): string {
  return new Date(value).toISOString().slice(0, 'YYYY-MM-DD'.length);
}

function readNumberCategories(categories: readonly ChartCategory[]): readonly number[] | undefined {
  if (!categories.every(category => typeof category === 'number')) {
    return undefined;
  }
  return categories.toSorted((first, second) => first - second);
}

function computeCategoryStep(numbers: readonly number[]): number {
  const step = numbers.reduce((smallest, value, index) => {
    const gap = value - (numbers[index - 1] ?? value);
    if (gap > 0) {
      return Math.min(smallest, gap);
    }
    return smallest;
  }, Infinity);
  return Number.isFinite(step) ? step : 1;
}

function computeCategoryKey(category: ChartCategory): string {
  return `${typeof category}:${String(category)}`;
}
