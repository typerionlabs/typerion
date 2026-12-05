import * as v from 'valibot';

import {createChartPick, readChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ControlPlacer} from '#/sandbox/controls.ts';
import {computePlotlyAxes} from '#/sandbox/display/plotlyModel.ts';
import {chartPickAxesSchema} from '#/schemas/chartPicks.ts';

/*
 * Schemas.
 */

const sourceSchema = v.strictObject({
  axes: chartPickAxesSchema
});

const plotlySchema = v.object({
  data: v.array(v.record(v.string(), v.unknown())),
  layout: v.record(v.string(), v.unknown())
});

/** @sideEffect Registers a native chart with the same retained broker as TypeScript charts. */
export function makeNativeChartPick(
  placer: ControlPlacer,
  options: Readonly<Record<string, unknown>>,
  bindingId: string = crypto.randomUUID()
): void {
  const {axes, plotly, specJson, ...given} = options;
  if (typeof specJson === 'string') {
    createChartPick({
      placer,
      bindingId,
      source: {kind: 'spec', spec: JSON.parse(specJson), specJson},
      options: readChartPickOptions(given),
      readIsCurrent: () => true
    });
    return;
  }
  const source = typeof plotly === 'string' ? v.safeParse(plotlySchema, JSON.parse(plotly)) : undefined;
  if (source !== undefined && !source.success) {
    throw new TypeError('A Plotly axis pick needs its data traces and layout.');
  }
  const channels = given.pick === 'xy' ? (['x', 'y'] as const) : [given.pick];
  const discovered =
    source === undefined ? axes : computePlotlyAxes(source.output.data, source.output.layout, channels);
  const parsed = v.safeParse(sourceSchema, {axes: discovered});
  if (!parsed.success) {
    throw new TypeError(
      `This native chart cannot read its pick source at ${v.getDotPath(parsed.issues[0])}: ${parsed.issues[0].message}`
    );
  }
  createChartPick({
    placer,
    bindingId,
    source: {kind: 'read', axes: parsed.output.axes, rows: []},
    options: readChartPickOptions(given),
    readIsCurrent: () => true
  });
}
