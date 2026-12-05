/*
 * The controls a cell asks for, as the host draws them. The value lives in the runtime as a signal,
 * and the host sends each move back.
 */

import * as v from 'valibot';

import {checkIsIsoDay, checkIsTimeZone, checkIsWallClock} from '#/lib/calendar.ts';
import {checkPickMetadataBudget} from '#/lib/chartPickAdmission.ts';
import {
  bindingIdSchema,
  chartPickAxesSchema,
  chartPickPartsSchema,
  chartPickTimeSchema,
  chartPickValueSchema
} from '#/schemas/chartPicks.ts';
import type {ChartPickAxis, ChartPickPart} from '#/schemas/chartPicks.ts';
import {MAX_CONTROLS, MAX_CONTROL_LABEL_LENGTH, MAX_TEXT_LENGTH} from '#/schemas/limits.ts';

/*
 * Types.
 */

/** What a slider or a number keeps its value to. */
export type Track = {
  readonly min: number | undefined;
  readonly max: number | undefined;
  readonly step: number | undefined;
};

/*
 * Constants.
 */

export const MAX_OPTIONS = 200;

export const MAX_CONTROL_TEXT_LENGTH = 100_000;

/** The most lines a text box shows, past which it scrolls. */
export const MAX_TEXT_LINES = 100;

/** Each file input has its own selection budget. These are not interpreter or notebook RAM limits. */
export const READER_FILE_LIMITS = {totalBytes: 100_000_000, fileCount: 1000} as const;

const BYTES_PER_MB = 1_000_000;

const FILE_TOTAL_REFUSAL = `Files in one input are limited to ${READER_FILE_LIMITS.totalBytes / BYTES_PER_MB} MB in total.`;
const FILE_COUNT_REFUSAL = `Files in one input are limited to ${READER_FILE_LIMITS.fileCount.toLocaleString('en-US')} files.`;

export const ICON_NAMES = ['play', 'pause', 'restart'] as const;

/** How far a value may sit from its step, for the rounding of decimal steps. */
const STEP_TOLERANCE = 1e-9;

const MAX_STEP_DECIMALS = 20;
const categoryDomains = new WeakMap<readonly (string | number)[], ReadonlySet<string | number>>();

/*
 * Schemas.
 */

const finiteSchema = v.pipe(v.number(), v.finite());

export const controlIdSchema = v.pipe(
  v.number(),
  v.safeInteger(),
  v.minValue(0),
  v.maxValue(MAX_CONTROLS - 1)
);

const labelSchema = v.pipe(v.string(), v.maxLength(MAX_CONTROL_LABEL_LENGTH));

const optionalLabelSchema = v.undefinedable(labelSchema);

const optionalFiniteSchema = v.undefinedable(finiteSchema);

const numberPairSchema = v.tuple([finiteSchema, finiteSchema]);

const longTextSchema = v.pipe(v.string(), v.maxLength(MAX_CONTROL_TEXT_LENGTH));

/** The length is checked first, so a forged list of millions costs nothing to refuse. */
const optionCountSchema = v.custom<readonly unknown[]>(
  input => Array.isArray(input) && input.length <= MAX_OPTIONS
);

const pickedSchema = v.pipe(optionCountSchema, v.array(labelSchema));

const optionSchema = v.strictObject({
  value: labelSchema,
  label: labelSchema,
  icon: v.undefinedable(v.picklist(ICON_NAMES))
});

const optionsSchema = v.pipe(optionCountSchema, v.array(optionSchema));

const recordedOptionsSchema = v.pipe(optionCountSchema, v.array(v.partial(optionSchema, ['icon'])));

const scaleSchema = v.picklist(['linear', 'log']);

/** A day the calendar has, so `2026-02-31` is refused. */
const daySchema = v.pipe(v.string(), v.check(checkIsIsoDay));

const optionalDaySchema = v.undefinedable(daySchema);

const dayPairSchema = v.tuple([daySchema, daySchema]);

const wallClockSchema = v.pipe(v.string(), v.check(checkIsWallClock));

const colorSchema = v.pipe(v.string(), v.hexColor(), v.length('#000000'.length));

const revisionSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const fileKeySchema = v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_CONTROL_LABEL_LENGTH));

const fileMetadataSchema = v.strictObject({
  name: v.string(),
  size: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  type: v.string()
});

const fileCountSchema = v.custom<readonly unknown[]>(
  input => Array.isArray(input) && input.length <= READER_FILE_LIMITS.fileCount,
  FILE_COUNT_REFUSAL
);

export const fileChoiceSchema = v.strictObject({
  files: v.pipe(
    fileCountSchema,
    v.array(v.instance(File)),
    v.check(files => describeReaderFileRefusal(files) === undefined, FILE_TOTAL_REFUSAL),
    v.readonly()
  ),
  key: fileKeySchema,
  revision: revisionSchema
});

const fileControlSchema = v.strictObject({
  kind: v.literal('file'),
  id: controlIdSchema,
  label: v.optional(labelSchema),
  accept: v.array(
    v.pipe(
      labelSchema,
      v.check(type => type.startsWith('.') || type.includes('/'))
    )
  ),
  count: v.picklist(['one', 'several']),
  key: fileKeySchema,
  revision: revisionSchema,
  value: v.pipe(
    fileCountSchema,
    v.array(fileMetadataSchema),
    v.check(files => describeReaderFileRefusal(files) === undefined, FILE_TOTAL_REFUSAL)
  )
});

/**
 * Native bodies report only the file controls they actually called, including on failure. Their ids
 * share one call order with the body's value controls, so they rise but may skip.
 */
export const nativeFileControlsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_CONTROLS),
  v.array(v.strictObject({...fileControlSchema.entries, exportName: v.optional(labelSchema)})),
  v.check(controls => checkIdsRise(controls)),
  v.readonly()
);

/** The `typerion.input` calls a native body can make besides `file`, by TypeScript's names. */
const NATIVE_VALUE_CONTROLS = [
  'slider',
  'number',
  'text',
  'date',
  'datetime',
  'color',
  'choice',
  'multiselect',
  'toggle',
  'button',
  'chartPick',
  'play'
] as const;

/** More options than any control takes, so a forged call costs little. */
const MAX_CONTROL_OPTIONS = 12;

const nativeChartPickSchemas = [
  v.strictObject({
    kind: v.literal('chartPick'),
    id: controlIdSchema,
    options: v.strictObject({
      pick: v.picklist(['point', 'points']),
      label: v.optional(optionalLabelSchema)
    }),
    source: v.variant('kind', [
      v.strictObject({
        kind: v.literal('plotly'),
        traces: v.array(
          v.strictObject({
            rowCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
            xField: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
          })
        )
      }),
      v.strictObject({
        kind: v.picklist(['svg', 'vega-lite']),
        rowCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
        xField: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))
      })
    ])
  })
] as const;

/**
 * A native body's value control as it called it: the options pass to TypeScript's own control again
 * in the runtime, which checks them and refuses in its own words.
 */
export const nativeValueControlsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_CONTROLS),
  v.check(controls => checkPickMetadataBudget(controls, 'nativeControls')),
  v.array(
    v.union([
      v.strictObject({
        kind: v.picklist(NATIVE_VALUE_CONTROLS),
        id: controlIdSchema,
        options: v.pipe(
          v.record(v.string(), v.unknown()),
          v.check(options => Object.keys(options).length <= MAX_CONTROL_OPTIONS)
        )
      }),
      ...nativeChartPickSchemas
    ])
  ),
  v.check(controls => checkIdsRise(controls)),
  v.readonly()
);

const chartPickControlSchema = v.strictObject({
  kind: v.literal('chartPick'),
  id: controlIdSchema,
  label: optionalLabelSchema,
  axes: chartPickAxesSchema,
  value: chartPickPartsSchema,
  bindingId: bindingIdSchema,
  rowCount: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0)))
});

const valueControlSchemas = [
  v.strictObject({
    kind: v.literal('slider'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    min: finiteSchema,
    max: finiteSchema,
    step: optionalFiniteSchema,
    value: finiteSchema,
    defaultValue: finiteSchema,
    unit: optionalLabelSchema,
    scale: scaleSchema,
    isReversed: v.boolean()
  }),
  v.strictObject({
    kind: v.literal('range'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    min: finiteSchema,
    max: finiteSchema,
    step: optionalFiniteSchema,
    value: numberPairSchema,
    defaultValue: numberPairSchema,
    unit: optionalLabelSchema,
    scale: scaleSchema,
    isReversed: v.boolean()
  }),
  v.strictObject({
    kind: v.literal('number'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    min: optionalFiniteSchema,
    max: optionalFiniteSchema,
    step: optionalFiniteSchema,
    value: finiteSchema,
    defaultValue: finiteSchema,
    unit: optionalLabelSchema
  }),
  v.strictObject({
    kind: v.literal('text'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    value: longTextSchema,
    defaultValue: longTextSchema,
    lines: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_TEXT_LINES)),
    placeholder: optionalLabelSchema
  }),
  v.strictObject({
    kind: v.literal('date'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    value: daySchema,
    defaultValue: daySchema,
    min: optionalDaySchema,
    max: optionalDaySchema
  }),
  v.strictObject({
    kind: v.literal('dateRange'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    value: dayPairSchema,
    defaultValue: dayPairSchema,
    min: optionalDaySchema,
    max: optionalDaySchema
  }),
  /** A time as its zone's clock reads it, the same for every reader, so server rendering is right for all. */
  v.strictObject({
    kind: v.literal('datetime'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    value: wallClockSchema,
    defaultValue: wallClockSchema,
    /** Without a fixed zone, the field uses the reader's own and doesn't name it. */
    timeZone: optionalLabelSchema
  }),
  v.strictObject({
    kind: v.literal('color'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    value: colorSchema,
    defaultValue: colorSchema
  }),
  v.strictObject({
    kind: v.literal('choice'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    options: optionsSchema,
    value: labelSchema
  }),
  v.strictObject({
    kind: v.literal('multiselect'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    options: optionsSchema,
    value: pickedSchema
  }),
  v.strictObject({
    kind: v.literal('toggle'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    value: v.boolean()
  }),
  v.strictObject({
    kind: v.literal('button'),
    id: controlIdSchema,
    label: labelSchema,
    value: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
  }),
  v.strictObject({
    kind: v.literal('play'),
    id: controlIdSchema,
    label: optionalLabelSchema,
    isPlaying: v.boolean()
  })
] as const;

export const controlDescriptorSchema = v.variant('kind', [
  fileControlSchema,
  chartPickControlSchema,
  ...valueControlSchemas
]);

const [
  sliderControlSchema,
  rangeControlSchema,
  numberControlSchema,
  textControlSchema,
  dateControlSchema,
  dateRangeControlSchema,
  datetimeControlSchema,
  colorControlSchema,
  choiceControlSchema,
  multiselectControlSchema,
  toggleControlSchema,
  buttonControlSchema,
  playControlSchema
] = valueControlSchemas;

const recordedFileControlSchema = v.strictObject({
  ...v.omit(fileControlSchema, ['key', 'revision']).entries,
  accept: v.pipe(
    v.custom<readonly unknown[]>(
      input => Array.isArray(input) && input.length <= MAX_OPTIONS,
      `A recorded file input accepts at most ${MAX_OPTIONS} file types.`
    ),
    fileControlSchema.entries.accept
  )
});

// JSON omits `undefined` properties that live Worker messages retain.
const recordedControlDescriptorSchema = v.variant('kind', [
  recordedFileControlSchema,
  v.partial(v.omit(chartPickControlSchema, ['bindingId']), ['label']),
  v.partial(sliderControlSchema, ['label', 'step', 'unit']),
  v.partial(rangeControlSchema, ['label', 'step', 'unit']),
  v.partial(numberControlSchema, ['label', 'min', 'max', 'step', 'unit']),
  v.partial(textControlSchema, ['label', 'placeholder']),
  v.partial(dateControlSchema, ['label', 'min', 'max']),
  v.partial(dateRangeControlSchema, ['label', 'min', 'max']),
  v.partial(datetimeControlSchema, ['label', 'timeZone']),
  v.partial(colorControlSchema, ['label']),
  v.strictObject({
    ...v.partial(choiceControlSchema, ['label']).entries,
    options: recordedOptionsSchema
  }),
  v.strictObject({
    ...v.partial(multiselectControlSchema, ['label']).entries,
    options: recordedOptionsSchema
  }),
  v.partial(toggleControlSchema, ['label']),
  buttonControlSchema,
  v.partial(playControlSchema, ['label'])
]);

const clockValueSchema = v.strictObject({
  isPlaying: v.boolean(),
  seconds: v.optional(v.pipe(finiteSchema, v.minValue(0)))
});

export const controlValueSchema = v.union([
  finiteSchema,
  numberPairSchema,
  longTextSchema,
  pickedSchema,
  v.boolean(),
  clockValueSchema,
  fileChoiceSchema,
  chartPickValueSchema
]);

/** The value of each kind that needs no range or options to check. */
const VALUE_SCHEMA_BY_KIND = {
  text: longTextSchema,
  date: daySchema,
  dateRange: dayPairSchema,
  datetime: wallClockSchema,
  color: colorSchema,
  toggle: v.boolean(),
  button: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  play: v.strictObject({isPlaying: v.boolean(), seconds: v.optional(v.literal(0))})
} as const;

const SNAPSHOT_VALUE_SCHEMA_BY_KIND = {
  ...VALUE_SCHEMA_BY_KIND,
  slider: finiteSchema,
  number: finiteSchema,
  range: numberPairSchema,
  choice: labelSchema,
  multiselect: pickedSchema,
  file: fileChoiceSchema,
  chartPick: chartPickValueSchema,
  play: clockValueSchema
} as const;

const controlSnapshotSchema = v.pipe(
  v.strictObject({
    kind: v.picklist(controlDescriptorSchema.options.map(option => option.entries.kind.literal)),
    id: controlIdSchema,
    label: optionalLabelSchema,
    exportName: optionalLabelSchema,
    value: controlValueSchema,
    defaultValue: v.optional(controlValueSchema)
  }),
  v.check(
    snapshot => v.is(SNAPSHOT_VALUE_SCHEMA_BY_KIND[snapshot.kind], snapshot.value),
    'A saved control value must fit its kind.'
  )
);

/** The length is checked first, so a forged list of millions costs nothing to refuse. */
export const controlDescriptorsSchema = v.pipe(
  v.custom<readonly unknown[]>(
    input =>
      Array.isArray(input) && input.length <= MAX_CONTROLS && checkPickMetadataBudget(input, 'controls')
  ),
  v.array(controlDescriptorSchema)
);

/** Recorded choices retain their appearance without live file or chart authority. */
export const recordedControlDescriptorsSchema = v.pipe(
  v.custom<readonly unknown[]>(
    input =>
      Array.isArray(input) && input.length <= MAX_CONTROLS && checkPickMetadataBudget(input, 'controls')
  ),
  v.array(recordedControlDescriptorSchema),
  v.check(
    controls => new Set(controls.map(control => control.id)).size === controls.length,
    'Recorded control identities must be unique.'
  )
);

/**
 * Counts first, so oversized saved state never visits its controls. Callers can retain immutable
 * checkpoints without copying them.
 */
export const controlSnapshotsSchema = v.pipe(
  v.custom<readonly unknown[]>(
    input =>
      Array.isArray(input) && input.length <= MAX_CONTROLS && checkPickMetadataBudget(input, 'snapshots')
  ),
  v.array(controlSnapshotSchema),
  v.check(
    snapshots => new Set(snapshots.map(snapshot => snapshot.id)).size === snapshots.length,
    'Saved control identities must be unique.'
  ),
  v.readonly()
);

/** The identities a recorded control lost, as ones no run issues. */
/** The identity a recorded file input or chart pick takes, which no run issues. */
const RECORDED_KEY = 'typerion-recorded';

const RECORDED_IDENTITY: Readonly<Partial<Record<string, object>>> = {
  file: {key: RECORDED_KEY, revision: 0},
  chartPick: {bindingId: RECORDED_KEY}
};

/*
 * Inferred types.
 */

export type ControlDescriptor = v.InferOutput<typeof controlDescriptorSchema>;

export type RecordedControlDescriptor = v.InferOutput<typeof recordedControlDescriptorSchema>;

/** A control's author label, export identity and full acknowledged value, including kept clock time. */
export type ControlSnapshot = v.InferOutput<typeof controlSnapshotSchema>;

export type ControlValue = v.InferOutput<typeof controlValueSchema>;

export type ControlKind = ControlDescriptor['kind'];

export type NativeFileControl = v.InferOutput<typeof nativeFileControlsSchema>[number];

export type NativeValueControl = v.InferOutput<typeof nativeValueControlsSchema>[number];

export type IconName = (typeof ICON_NAMES)[number];

/*
 * Helpers.
 */

/** Keeps visible control state without retaining live file or chart authority. */
export function computeRecordedControls(
  controls: readonly ControlDescriptor[]
): readonly RecordedControlDescriptor[] {
  return controls.map(control => {
    if (control.kind === 'chartPick') {
      return {
        kind: control.kind,
        id: control.id,
        label: control.label,
        axes: control.axes,
        value: control.value,
        rowCount: control.rowCount
      };
    }
    if (control.kind !== 'file') {
      return control;
    }
    return {
      kind: control.kind,
      id: control.id,
      label: control.label,
      accept: control.accept,
      count: control.count,
      value: control.value
    };
  });
}

/**
 * Whether `control` is a recorded file input, which its cell's own run replaces. A file chosen in it
 * would reach no live control, so a page holds it until then.
 */
export function checkIsRecordedFile(control: ControlDescriptor): boolean {
  return control.kind === 'file' && control.key === RECORDED_KEY;
}

/**
 * Recorded controls as a page draws them before their cell runs: every field their kind has, and for
 * a file input or a chart pick an identity no run issues, so what a reader does to one before then
 * matches no live control.
 */
export function reviveRecordedControls(
  controls: readonly RecordedControlDescriptor[]
): readonly ControlDescriptor[] {
  return controls.map(control => {
    const kind = controlDescriptorSchema.options.find(option => option.entries.kind.literal === control.kind);
    const recorded: Readonly<Record<string, unknown>> = control;
    const fields = Object.fromEntries(
      Object.keys(kind?.entries ?? {}).map(key => [key, reviveRecordedField(recorded[key])])
    );
    return v.parse(controlDescriptorSchema, {...fields, ...RECORDED_IDENTITY[control.kind]});
  });
}

/**
 * A recorded field as its live schema reads it. A record leaves out an option's absent icon, and a live
 * option names every field it has.
 */
function reviveRecordedField(field: unknown): unknown {
  const options = v.safeParse(recordedOptionsSchema, field);
  if (!options.success) {
    return field;
  }
  return options.output.map(option => ({value: option.value, label: option.label, icon: option.icon}));
}

/**
 * Whether `value` is one the control `descriptor` draws could hold: within its range, on its step,
 * among its options, and in order, so the host never draws what the control can't be.
 */
export function checkIsControlValue(descriptor: ControlDescriptor, value: ControlValue): boolean {
  if (descriptor.kind === 'chartPick') {
    return checkIsChartPickValue(descriptor, value);
  }
  if (descriptor.kind === 'file') {
    return (
      v.is(fileChoiceSchema, value) &&
      value.key === descriptor.key &&
      (descriptor.count === 'several' || value.files.length <= 1) &&
      value.files.every(file => checkIsAcceptedFile(file, descriptor.accept))
    );
  }
  if (descriptor.kind === 'slider' || descriptor.kind === 'number') {
    return typeof value === 'number' && checkIsOnTrack(value, descriptor);
  }
  if (descriptor.kind === 'range') {
    return (
      v.is(numberPairSchema, value) &&
      value[0] <= value[1] &&
      value.every(end => checkIsOnTrack(end, descriptor))
    );
  }
  if (descriptor.kind === 'date') {
    return v.is(daySchema, value) && checkIsWithinDays(value, descriptor);
  }
  if (descriptor.kind === 'dateRange') {
    return (
      v.is(dayPairSchema, value) &&
      value[0] <= value[1] &&
      value.every(day => checkIsWithinDays(day, descriptor))
    );
  }
  if (descriptor.kind === 'choice' || descriptor.kind === 'multiselect') {
    return checkIsPicked(descriptor.kind, descriptor.options, value);
  }
  return v.is(VALUE_SCHEMA_BY_KIND[descriptor.kind], value);
}

/** A whole-input refusal from metadata alone, before reading, staging or dropping any chosen file. */
export function describeReaderFileRefusal(files: readonly {readonly size: number}[]): string | undefined {
  if (files.length > READER_FILE_LIMITS.fileCount) {
    return FILE_COUNT_REFUSAL;
  }
  let totalBytes = 0;
  for (const file of files) {
    totalBytes += file.size;
    if (totalBytes > READER_FILE_LIMITS.totalBytes) {
      return FILE_TOTAL_REFUSAL;
    }
  }
  return undefined;
}

/** Only metadata crosses downward. The original `File` objects remain in recovery checkpoints. */
export function describeFileChoice(choice: v.InferOutput<typeof fileChoiceSchema>) {
  return {
    key: choice.key,
    revision: choice.revision,
    value: choice.files.map(file => ({name: file.name, size: file.size, type: file.type}))
  };
}

/** A chooser's extensions and MIME patterns apply equally to UI moves and restored values. */
export function checkIsAcceptedFile(file: File, accept: readonly string[]): boolean {
  return (
    accept.length === 0 ||
    accept.some(pattern => {
      const lowered = pattern.toLowerCase();
      if (lowered.startsWith('.')) {
        return file.name.toLowerCase().endsWith(lowered);
      }
      if (lowered.endsWith('/*')) {
        return file.type.toLowerCase().startsWith(lowered.slice(0, -1));
      }
      return file.type.toLowerCase() === lowered;
    })
  );
}

/**
 * The first control the host can't draw: one whose bounds are out of order, whose step doesn't move,
 * whose zone isn't a zone, or whose value or default it couldn't hold. A forged descriptor of any of
 * those would stop the control from drawing, so the host never draws one.
 */
export function findUnheldControl(controls: readonly ControlDescriptor[]): ControlDescriptor | undefined {
  return controls.find(descriptor => !checkIsHeldControl(descriptor));
}

/** A failed body may retain only descriptors the host can both parse and draw. */
export function checkIsDrawableControl(descriptor: ControlDescriptor): boolean {
  return v.is(controlDescriptorSchema, descriptor) && checkIsHeldControl(descriptor);
}

function checkIsHeldControl(descriptor: ControlDescriptor): boolean {
  return (
    checkIsControlConfiguration(descriptor) &&
    checkIsControlValue(descriptor, readDescribedValue(descriptor)) &&
    checkIsControlValue(descriptor, readDescribedDefault(descriptor))
  );
}

/** Constraints beyond current and default value membership. */
function checkIsControlConfiguration(descriptor: ControlDescriptor): boolean {
  if (descriptor.kind === 'chartPick') {
    return checkIsChartConfiguration(descriptor);
  }
  if (descriptor.kind === 'file') {
    return descriptor.count === 'several' || descriptor.value.length <= 1;
  }
  return checkIsStandardControlConfiguration(descriptor);
}

function checkIsStandardControlConfiguration(
  descriptor: Exclude<ControlDescriptor, {kind: 'chartPick' | 'file'}>
): boolean {
  if (descriptor.kind === 'slider' || descriptor.kind === 'range' || descriptor.kind === 'number') {
    return checkIsTrackConfiguration(descriptor);
  }
  return descriptor.kind !== 'datetime' || checkIsNamedZone(descriptor.timeZone);
}

function checkIsTrackConfiguration(
  descriptor: Extract<ControlDescriptor, {kind: 'slider' | 'range' | 'number'}>
): boolean {
  return (
    (descriptor.min === undefined || descriptor.min !== descriptor.max) && checkIsForward(descriptor.step)
  );
}

function checkIsForward(step: number | undefined): boolean {
  return step === undefined || step > 0;
}

function checkIsNamedZone(timeZone: string | undefined): boolean {
  return timeZone === undefined || checkIsTimeZone(timeZone);
}

/** The value a descriptor's Reset goes back to, or its value for a kind with no default of its own. */
function readDescribedDefault(descriptor: ControlDescriptor): ControlValue {
  if ('defaultValue' in descriptor) {
    return Array.isArray(descriptor.defaultValue) ? [...descriptor.defaultValue] : descriptor.defaultValue;
  }
  return readDescribedValue(descriptor);
}

/** The value a descriptor draws its control at, in the form a change to it crosses in. */
function readDescribedValue(descriptor: ControlDescriptor): ControlValue {
  if (descriptor.kind === 'chartPick') {
    return {pick: descriptor.value, bindingId: descriptor.bindingId};
  }
  if (descriptor.kind === 'file') {
    return {files: [], key: descriptor.key, revision: descriptor.revision};
  }
  if (descriptor.kind === 'play') {
    return {isPlaying: descriptor.isPlaying};
  }
  return descriptor.kind === 'range' || descriptor.kind === 'dateRange' || descriptor.kind === 'multiselect'
    ? [...descriptor.value]
    : descriptor.value;
}

/**
 * `value` held to `bounds` and moved to the nearest step from the low end. A step past the high end
 * goes back one, as a browser's range input does. `NaN` stays `NaN`.
 */
export function fitToTrack(value: number, bounds: Track): number {
  const low = bounds.min ?? -Infinity;
  const high = bounds.max ?? Infinity;
  const clamped = Math.min(high, Math.max(low, value));
  const {step} = bounds;
  if (step === undefined) {
    return clamped;
  }
  const base = bounds.min ?? 0;
  const snapped = roundToStep(base + Math.round((clamped - base) / step) * step, step);
  if (snapped > high) {
    return roundToStep(snapped - step, step);
  }
  return snapped < low ? roundToStep(snapped + step, step) : snapped;
}

function checkIsOnTrack(value: number, bounds: Track): boolean {
  const isWithin = value >= (bounds.min ?? -Infinity) && value <= (bounds.max ?? Infinity);
  const fitted = fitToTrack(value, bounds);
  return isWithin && Math.abs(fitted - value) <= STEP_TOLERANCE * Math.max(1, Math.abs(value));
}

/** Rounded to the step's own decimals, so steps of 0.1 give 0.3, not 0.30000000000000004. */
function roundToStep(value: number, step: number): number {
  // A step such as 1e-7 writes its decimals in its exponent.
  const [mantissa = '', exponent = '0'] = String(step).split('e');
  const decimals = Math.max(0, (mantissa.split('.')[1] ?? '').length - Number(exponent));
  return Number(value.toFixed(Math.min(decimals, MAX_STEP_DECIMALS)));
}

function checkIsWithinDays(
  day: string,
  bounds: {readonly min: string | undefined; readonly max: string | undefined}
): boolean {
  return (bounds.min === undefined || day >= bounds.min) && (bounds.max === undefined || day <= bounds.max);
}

function checkIsPicked(
  kind: 'choice' | 'multiselect',
  options: readonly {readonly value: string}[],
  value: ControlValue
): boolean {
  const values = new Set(options.map(option => option.value));
  if (kind === 'choice') {
    return typeof value === 'string' && values.has(value);
  }
  return Array.isArray(value) && value.every(picked => typeof picked === 'string' && values.has(picked));
}

function checkIsChartPickValue(
  descriptor: Extract<ControlDescriptor, {kind: 'chartPick'}>,
  value: ControlValue
): boolean {
  if (
    !v.is(chartPickValueSchema, value) ||
    value.bindingId !== descriptor.bindingId ||
    value.pick.length !== descriptor.axes.length
  ) {
    return false;
  }
  return descriptor.axes.every((axis, index) =>
    checkIsChartPartHeld(axis, value.pick[index], descriptor.rowCount)
  );
}

function checkIsChartPartHeld(
  axis: ChartPickAxis,
  part: ChartPickPart | undefined,
  rowCount: number | undefined
): boolean {
  if (part === undefined) {
    return false;
  }
  if (part.kind === 'all') {
    return true;
  }
  if (axis.kind === 'number' || axis.kind === 'time') {
    return checkIsRangePartHeld(axis, part);
  }
  if (axis.kind === 'category') {
    return checkIsCategoryPartHeld(axis, part);
  }
  return checkIsPointPartHeld(axis, part, rowCount);
}

function checkIsRangePartHeld(
  axis: Extract<ChartPickAxis, {kind: 'number' | 'time'}>,
  part: ChartPickPart
): boolean {
  if (part.kind !== 'range' || part.range[0] < axis.extent[0] || part.range[1] > axis.extent[1]) {
    return false;
  }
  return axis.kind !== 'time' || part.range.every(value => v.is(chartPickTimeSchema, value));
}

function checkIsCategoryPartHeld(
  axis: Extract<ChartPickAxis, {kind: 'category'}>,
  part: ChartPickPart
): boolean {
  if (part.kind !== 'categories') {
    return false;
  }
  const domain = readCategoryDomain(axis.categories);
  return part.categories.every(category => domain.has(category));
}

function checkIsPointPartHeld(
  axis: Extract<ChartPickAxis, {kind: 'point' | 'points'}>,
  part: ChartPickPart,
  rowCount: number | undefined
): boolean {
  const holdsPoint = (point: {series: number; index: number}): boolean =>
    rowCount !== undefined && point.series === 0 && point.index < rowCount;
  if (axis.kind === 'point' && part.kind === 'point') {
    return holdsPoint(part.point);
  }
  return axis.kind === 'points' && part.kind === 'points' && part.points.every(holdsPoint);
}

/** @sideEffect Caches membership indexes for immutable domains. */
function readCategoryDomain(categories: readonly (string | number)[]): ReadonlySet<string | number> {
  const cached = categoryDomains.get(categories);
  if (cached !== undefined) {
    return cached;
  }
  const domain = new Set(categories);
  if (Object.isFrozen(categories)) {
    categoryDomains.set(categories, domain);
  }
  return domain;
}

function checkIsChartConfiguration(descriptor: Extract<ControlDescriptor, {kind: 'chartPick'}>): boolean {
  const {axes} = descriptor;
  const hasAxes =
    axes.length === 1 || (axes.length === 2 && axes[0]?.channel === 'x' && axes[1]?.channel === 'y');
  const hasPoints = axes.some(axis => axis.kind === 'point' || axis.kind === 'points');
  return hasAxes && (!hasPoints || descriptor.rowCount !== undefined);
}

function checkIdsRise(controls: readonly {readonly id: number}[]): boolean {
  return controls.every((control, index) => index === 0 || control.id > (controls[index - 1]?.id ?? -1));
}
