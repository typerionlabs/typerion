import * as v from 'valibot';

import type {ChartPickPart} from '#/schemas/chartPicks.ts';
import {checkIsControlValue} from '#/schemas/controls.ts';
import type {ControlDescriptor} from '#/schemas/controls.ts';
import {chartPickMessageSchema, recordedLegendPickMessageSchema} from '#/schemas/messages.ts';

/** @sideEffect Tracks ordered selections after the frame's first admitted interaction. */
export function createChartPickReceiver(
  source: 'live' | 'recorded',
  onPick: (pick: readonly ChartPickPart[]) => void
): (data: unknown, control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>) => void {
  const state: {bindingId: string | undefined; revision: number} = {bindingId: undefined, revision: 0};
  return (data, control) => {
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
        ? message.controlId === control.id
        : message.bindingId === control.bindingId;
    const revision = state.bindingId === control.bindingId ? state.revision : 0;
    if (
      !isCurrent ||
      message.revision <= revision ||
      !checkIsControlValue(control, {bindingId: control.bindingId, pick: message.pick})
    ) {
      return;
    }
    state.bindingId = control.bindingId;
    state.revision = message.revision;
    onPick(message.pick);
  };
}
