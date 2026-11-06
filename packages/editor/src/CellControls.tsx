import type {ControlDescriptor, ControlValue} from '@typerionlabs/runtime';
import {
  ChoicePills,
  ColorPicker,
  NativeButton,
  NativeSelect,
  NumberField,
  RangeSlider,
  Slider,
  Switch,
  TextField
} from '@typerionlabs/ui';
import {useEffect, useRef, useState} from 'react';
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
  color: 'Color'
};

/** How each kind of control draws. A kind the design system has no primitive for says its value. */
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
  date: UndrawnControl,
  dateRange: UndrawnControl,
  datetime: UndrawnControl,
  color: ColorControl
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
 * paused as it was, so a paused reader can look at the first frame before it moves.
 */
function PlayControl({control, name, onChange}: ControlViewProps<KindOf<'play'>>) {
  return (
    <div className={transport} role="group" aria-label={name}>
      <NativeButton
        size="sm"
        aria-label={`${control.isPlaying ? 'Pause' : 'Play'} ${name}`}
        onPress={() => onChange({isPlaying: !control.isPlaying})}
      >
        {control.isPlaying ? 'Pause' : 'Play'}
      </NativeButton>
      <NativeButton
        size="sm"
        aria-label={`Restart ${name}`}
        onPress={() => onChange({isPlaying: control.isPlaying, seconds: 0})}
      >
        Restart
      </NativeButton>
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

function ColorControl({control, name, onChange}: ControlViewProps<KindOf<'color'>>) {
  return (
    <ColorPicker label={name} value={control.value} defaultValue={control.defaultValue} onChange={onChange} />
  );
}

/** A control the design system has no primitive for yet, which says its value rather than hiding it. */
function UndrawnControl({control, name}: ControlViewProps<ControlDescriptor>) {
  return (
    <p className={undrawn}>
      <span className={controlLegend}>{name}</span> <code>{computeValueText(control)}</code>
    </p>
  );
}

/*
 * Styles.
 */

const controlList = css({display: 'flex', flexDirection: 'column', gap: 'output.gap'});

const controlLegend = css({fontSize: 'caption', color: 'text.muted'});

const transport = css({display: 'flex', gap: 'control.gap'});

const undrawn = css({fontSize: 'note'});

/*
 * Helpers.
 */

function computeValueText(control: ControlDescriptor): string {
  if (control.kind === 'play') {
    return control.isPlaying ? 'playing' : 'paused';
  }
  const unit = 'unit' in control && control.unit !== undefined ? ` ${control.unit}` : '';
  return Array.isArray(control.value)
    ? `${control.value.join(' to ')}${unit}`
    : `${String(control.value)}${unit}`;
}

/**
 * The options as the design system draws them. An option's icon is left out, since `ui` has no play,
 * pause or restart glyph to draw it with yet, and its label says the same.
 */
function readOptions(
  options: KindOf<'choice'>['options']
): readonly {readonly value: string; readonly label: string}[] {
  return options.map(option => ({value: option.value, label: option.label}));
}
