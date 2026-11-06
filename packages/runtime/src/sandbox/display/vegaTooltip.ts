/*
 * A Vega-Lite chart's hover details, each field once. Vega-Lite lists every channel, so a field drawn on
 * two, such as `xOffset` and `color` both `city`, would show twice under two titles. The page gives a
 * chart without its own tooltip one that lists each field once, under the title its author gave it on
 * any channel.
 */

import {computeHoverName} from '#/sandbox/display/chartHover.ts';

/*
 * Types.
 */

type Spec = Readonly<Record<string, unknown>>;

/** A channel's field, or a count with none, as a tooltip lists it. */
type TooltipField = Readonly<Record<string, unknown>>;

/*
 * Constants.
 */

/** Channels whose field isn't one a reader reads off a mark. */
const SKIPPED_CHANNELS: ReadonlySet<string> = new Set([
  'tooltip',
  'href',
  'url',
  'description',
  'key',
  'order',
  'x2',
  'y2',
  'xError',
  'xError2',
  'yError',
  'yError2',
  // A panel's field, which its panel's header says, as Vega-Lite's own list leaves it out.
  'row',
  'column',
  'facet'
]);

/**
 * The order Vega-Lite lists channels in its own hover details: positions first, then offsets, then
 * marks' looks. A channel not named here follows, in the order the spec writes it.
 */
const CHANNEL_ORDER = [
  'x',
  'y',
  'theta',
  'radius',
  'longitude',
  'latitude',
  'xOffset',
  'yOffset',
  'color',
  'fill',
  'stroke',
  'opacity',
  'fillOpacity',
  'strokeOpacity',
  'strokeWidth',
  'strokeDash',
  'size',
  'angle',
  'shape',
  'time',
  'text',
  'detail'
] as const;

/** What makes two channels show the same value: their field and how it is summed, binned or cut. */
const IDENTITY_KEYS = ['field', 'aggregate', 'timeUnit', 'bin'] as const;

/** What a tooltip entry keeps of a channel, so Vega-Lite formats it as the channel does. */
const KEPT_KEYS = ['field', 'type', 'aggregate', 'timeUnit', 'bin', 'format', 'formatType'] as const;

/*
 * Helpers.
 */

/**
 * The spec with each view's tooltip listing every field once, unless its author wrote a tooltip. Views
 * inside a layer, a facet, a repeat or a concatenation are each given theirs.
 */
export function withTooltipFields(
  spec: Readonly<Record<string, unknown>>,
  inherited: Readonly<Record<string, unknown>> = {}
): Readonly<Record<string, unknown>> {
  const encoding = {...inherited, ...readRecord(spec.encoding)};
  if (Array.isArray(spec.layer)) {
    return {...spec, layer: spec.layer.map(layer => withTooltipFields(readRecord(layer), encoding))};
  }
  for (const key of ['concat', 'hconcat', 'vconcat'] as const) {
    const views = spec[key];
    if (Array.isArray(views)) {
      return {...spec, [key]: views.map(view => withTooltipFields(readRecord(view)))};
    }
  }
  if (spec.spec !== undefined) {
    return {...spec, spec: withTooltipFields(readRecord(spec.spec))};
  }
  if (spec.mark === undefined || checkHasOwnTooltip(spec, encoding)) {
    return spec;
  }
  const tooltip = computeTooltipFields(encoding);
  return tooltip === undefined ? spec : {...spec, encoding: {...readRecord(spec.encoding), tooltip}};
}

/**
 * Each field the channels draw, once, in the order they first appear: under the title any channel gives
 * it, else a plain field's name as hover details name it, else Vega-Lite's own title, such as "Count of
 * Records". `undefined` when a channel draws a range from two fields, which Vega-Lite's own list joins.
 */
function computeTooltipFields(encoding: Spec): readonly TooltipField[] | undefined {
  const channels = Object.entries(encoding)
    .filter(([channel]) => !SKIPPED_CHANNELS.has(channel))
    .toSorted(([a], [b]) => readChannelRank(a) - readChannelRank(b))
    .map(([, definition]) => readRecord(definition))
    .filter(definition => definition.field !== undefined || definition.aggregate !== undefined);
  if (channels.length === 0 || channels.some(definition => definition.bin === 'binned')) {
    return undefined;
  }
  const groups = groupByIdentity(channels);
  return [...groups.values()].map(group => {
    const [first = {}] = group;
    const kept = {
      ...Object.fromEntries(KEPT_KEYS.flatMap(key => (first[key] === undefined ? [] : [[key, first[key]]]))),
      // A day on a UTC scale reads as that day in every time zone, as the axis shows it. The field holds
      // bare days, so cutting it to the day on UTC loses nothing.
      ...(readRecord(first.scale).type === 'utc' && first.timeUnit === undefined
        ? {timeUnit: 'utcyearmonthdate'}
        : {})
    };
    const title = group.map(definition => definition.title).find(candidate => typeof candidate === 'string');
    const isPlain = first.aggregate === undefined && first.timeUnit === undefined && first.bin === undefined;
    if (title !== undefined) {
      return {...kept, title};
    }
    return isPlain && typeof first.field === 'string'
      ? {...kept, title: computeHoverName(first.field)}
      : kept;
  });
}

/** The channels that show the same value, together, in the order each value first appears. */
function groupByIdentity(channels: readonly Spec[]): ReadonlyMap<string, readonly Spec[]> {
  const groups = new Map<string, Spec[]>();
  for (const definition of channels) {
    const identity = JSON.stringify(IDENTITY_KEYS.map(key => definition[key] ?? null));
    groups.set(identity, [...(groups.get(identity) ?? []), definition]);
  }
  return groups;
}

/** Where a channel falls in Vega-Lite's own order of its hover details. */
function readChannelRank(channel: string): number {
  const rank = (CHANNEL_ORDER as readonly string[]).indexOf(channel);
  return rank === -1 ? CHANNEL_ORDER.length : rank;
}

/** Whether the author wrote a tooltip: as a channel, on the mark, or turned it off. */
function checkHasOwnTooltip(spec: Spec, encoding: Spec): boolean {
  return encoding.tooltip !== undefined || readRecord(spec.mark).tooltip !== undefined;
}

function readRecord(value: unknown): Spec {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Spec) : {};
}
