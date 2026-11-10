import type {ControlDescriptor, ControlValue} from '@typerionlabs/runtime';
import {describeReaderFileRefusal} from '@typerionlabs/runtime';
import {
  ChoicePills,
  ColorPicker,
  DatePicker,
  DateRangePicker,
  FileField,
  NativeButton,
  NativeIconButton,
  NativeSelect,
  NumberField,
  pauseGlyph,
  playGlyph,
  RangeSlider,
  restartGlyph,
  Slider,
  Switch,
  TextField
} from '@typerionlabs/ui';
import type {Glyph, PillOption} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';
import type {ComponentType} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Change = (value: ControlValue) => void;

type KindOf<Kind extends ControlDescriptor['kind']> = Extract<ControlDescriptor, {kind: Kind}>;

/** `name` is the control's own label, or one naming its cell when the author gave none. */
type ControlViewProps<Descriptor extends ControlDescriptor> = {
  control: Descriptor;
  name: string;
  onChange: Change;
};

/*
 * Constants.
 */

/** Past this many options, a choice is a menu rather than pills. */
const MAX_PILLS = 6;

/** How long typing pauses before a text control's cell hears it. */
const TEXT_SETTLE_MS = 300;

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
  file: 'File'
};

/** The glyph for each icon an author may name beside an option. */
const OPTION_GLYPHS: Readonly<Record<NonNullable<KindOf<'choice'>['options'][number]['icon']>, Glyph>> = {
  play: playGlyph,
  pause: pauseGlyph,
  restart: restartGlyph
};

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
  file: FileControl
};

/*
 * Components.
 */

/** The controls a cell drew, each sending a reader's move back to the runtime through `onChange`. */
export function CellControls({
  cellName,
  controls,
  onChange
}: {
  cellName: string;
  controls: readonly ControlDescriptor[];
  onChange: (controlId: number, value: ControlValue) => void;
}) {
  return (
    <ul className={controlList} aria-label={`Controls of cell ${cellName}`}>
      {controls.map(control => (
        <li key={control.id}>
          <Control cellName={cellName} control={control} onChange={value => onChange(control.id, value)} />
        </li>
      ))}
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
    <NumberField
      label={name}
      value={control.value}
      minValue={control.min}
      maxValue={control.max}
      step={control.step}
      onChange={value => {
        if (value !== undefined) {
          onChange(value);
        }
      }}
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
      <TextField
        label={name}
        value={draft ?? control.value}
        rows={control.lines > 1 ? control.lines : undefined}
        autoComplete="off"
        onChange={write}
      />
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
    return <NativeSelect label={name} value={control.value} options={options} onChange={onChange} />;
  }
  return (
    <ChoicePills
      label={name}
      options={options}
      selectionMode="single"
      value={control.value}
      onChange={onChange}
    />
  );
}

function ToggleControl({control, name, onChange}: ControlViewProps<KindOf<'toggle'>>) {
  return (
    <Switch isSelected={control.value} onChange={onChange}>
      {name}
    </Switch>
  );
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
    <ChoicePills
      label={name}
      options={options}
      selectionMode="multiple"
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
    <div className={controlStack}>
      {control.label !== undefined && <span className={controlLabel}>{control.label}</span>}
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
    <DatePicker
      label={name}
      granularity="minute"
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
    <div className={controlStack}>
      <span id={labelId} className={controlLabel}>
        {name}
      </span>
      <FileField
        labelId={labelId}
        accept={control.accept}
        count={control.count}
        value={control.value}
        checkSelection={describeReaderFileRefusal}
        onChange={files => {
          revision.current = Math.max(revision.current, control.revision) + 1;
          onChange({files: [...files], key: control.key, revision: revision.current});
        }}
      />
    </div>
  );
}

/*
 * Styles.
 */

const controlList = css({display: 'flex', flexDirection: 'column', gap: 'output.gap'});

const transport = css({display: 'flex', gap: 'control.gap'});

/** A clock's name above its transport, as every author control's name sits above it. */
const controlStack = css({display: 'grid', justifyItems: 'start', rowGap: 'field.gap'});

const controlLabel = css({fontFamily: 'code', fontSize: 'authorControl', color: 'text'});

/*
 * Helpers.
 */

/** The options as the design system draws them, each icon an author names as its glyph. */
function readOptions(options: KindOf<'choice'>['options']): readonly PillOption[] {
  return options.map(option => ({
    value: option.value,
    label: option.label,
    icon: option.icon === undefined ? undefined : OPTION_GLYPHS[option.icon]
  }));
}
