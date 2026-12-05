import * as v from 'valibot';

import {bindingIdSchema, chartPickPartsSchema} from '#/schemas/chartPicks.ts';
import {controlIdSchema} from '#/schemas/controls.ts';
import {figureValueSchema} from '#/schemas/displays.ts';
import {
  chartRedrawAnswerEntries,
  checkChartRedrawAnswer,
  FRAME_THEMES,
  RUNTIME_CHANNEL
} from '#/schemas/messages.ts';

const channelSchema = v.literal(RUNTIME_CHANNEL);

const showChartRedrawMessageSchema = v.pipe(
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-chart-redraw'),
    ...chartRedrawAnswerEntries
  }),
  v.check(answer => checkChartRedrawAnswer(answer), 'A chart answer holds its figure or its failure.')
);

/** The sandbox validates host commands before drawing or changing its selection. */
export const displayFrameMessageSchema = v.variant('type', [
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-display'),
    display: figureValueSchema,
    theme: v.picklist(FRAME_THEMES)
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-pick'),
    bindingId: bindingIdSchema,
    pick: chartPickPartsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-legend-pick'),
    controlId: controlIdSchema,
    pick: chartPickPartsSchema
  }),
  v.strictObject({channel: channelSchema, type: v.literal('reset-zoom')}),
  v.strictObject({channel: channelSchema, type: v.literal('leave-display')}),
  showChartRedrawMessageSchema
]);

export type DisplayFrameMessage = v.InferOutput<typeof displayFrameMessageSchema>;
