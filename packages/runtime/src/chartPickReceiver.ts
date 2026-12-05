import * as v from 'valibot';

import {MAX_MESSAGES_PER_SECOND} from '#/createRuntimeHost.ts';
import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import {checkIsControlValue, checkIsDrawableControl, controlDescriptorSchema} from '#/schemas/controls.ts';
import type {ControlDescriptor} from '#/schemas/controls.ts';
import {chartPickMessageSchema, recordedLegendPickMessageSchema} from '#/schemas/messages.ts';

/** @sideEffect Tracks ordered selections after the frame's first admitted interaction. */
export function createChartPickReceiver(
  source: 'live' | 'recorded',
  onPick: (pick: readonly ChartPickPart[]) => void
): (data: unknown, control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>) => void {
  const state = {
    control: undefined as Extract<ControlDescriptor, {readonly kind: 'chartPick'}> | undefined,
    revision: 0,
    windowStart: performance.now(),
    messages: 0
  };
  return (data, control) => {
    const now = performance.now();
    if (now - state.windowStart >= 1000) {
      state.windowStart = now;
      state.messages = 0;
    }
    state.messages += 1;
    if (state.messages > MAX_MESSAGES_PER_SECOND) {
      return;
    }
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
