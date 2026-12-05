import * as v from 'valibot';

import {checkHasChartRedrawMap} from '#/lib/chartRedrawMap.ts';
import {bindingIdSchema, chartPickPartsSchema} from '#/schemas/chartPicks.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import {
  checkIsControlValue,
  checkIsDrawableControl,
  controlDescriptorSchema,
  controlIdSchema
} from '#/schemas/controls.ts';
import type {ControlDescriptor} from '#/schemas/controls.ts';
import {chartRedrawSchema} from '#/schemas/displays.ts';
import type {ChartRedraw, FigureValue} from '#/schemas/displays.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';

/*
 * Schemas.
 */

const chartPickMessageSchema = v.strictObject({
  channel: v.literal(RUNTIME_CHANNEL),
  type: v.literal('chart-pick'),
  bindingId: bindingIdSchema,
  revision: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  pick: chartPickPartsSchema
});

const recordedLegendPickMessageSchema = v.strictObject({
  channel: v.literal(RUNTIME_CHANNEL),
  type: v.literal('recorded-legend-pick'),
  controlId: controlIdSchema,
  revision: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  pick: chartPickPartsSchema
});

/*
 * Helpers.
 */

/** @sideEffect Tracks ordered selections after the frame's first admitted interaction. */
export function createChartPickReceiver(
  source: 'live' | 'recorded',
  onPick: (pick: readonly ChartPickPart[]) => void
): (data: unknown, control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>) => void {
  const state = {
    control: undefined as Extract<ControlDescriptor, {readonly kind: 'chartPick'}> | undefined,
    revision: 0
  };
  return (data, control) => {
    const snapshot = readBindingSnapshot(control);
    const parsed = v.safeParse(
      source === 'recorded' ? recordedLegendPickMessageSchema : chartPickMessageSchema,
      data
    );
    if (!parsed.success) {
      return;
    }
    const message = parsed.output;
    const isCurrent =
      message.type === 'recorded-legend-pick'
        ? message.controlId === snapshot.id
        : message.bindingId === snapshot.bindingId;
    const revision = state.revision;
    if (
      !isCurrent ||
      message.revision <= revision ||
      !checkIsControlValue(snapshot, {bindingId: snapshot.bindingId, pick: message.pick})
    ) {
      return;
    }
    state.revision = message.revision;
    onPick(message.pick);
  };

  function readBindingSnapshot(
    control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>
  ): Extract<ControlDescriptor, {readonly kind: 'chartPick'}> {
    if (state.control?.bindingId === control.bindingId) {
      return state.control;
    }
    const parsed = v.safeParse(controlDescriptorSchema, control, {abortEarly: true});
    if (!parsed.success || parsed.output.kind !== 'chartPick' || !checkIsDrawableControl(parsed.output)) {
      throw new Error('Invalid chart pick control for display frame.');
    }
    state.control = parsed.output;
    state.revision = 0;
    return parsed.output;
  }
}

/** @sideEffect Asks the retained figure for fresh geometry and validates its reply. */
export async function computeChartRedrawReply(
  figure: Extract<FigureValue, {kind: 'svg'}>,
  chartId: number,
  redrawChart: () => Promise<ChartRedraw | undefined>
): Promise<{redraw?: ChartRedraw; error?: string}> {
  const redraw = await redrawChart();
  if (redraw !== undefined && !checkIsValidChartRedraw(figure, chartId, redraw)) {
    throw new Error('The chart redraw is invalid.');
  }
  return redraw === undefined ? {} : {redraw};
}

function checkIsValidChartRedraw(
  figure: Extract<FigureValue, {kind: 'svg'}>,
  chartId: number,
  redraw: ChartRedraw
): boolean {
  return (
    v.is(chartRedrawSchema, redraw) &&
    redraw.chartId === chartId &&
    checkHasChartRedrawMap(figure.pick, redraw)
  );
}
