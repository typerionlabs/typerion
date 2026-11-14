import * as v from 'valibot';

import {createChartPick, readChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ControlPlacer} from '#/sandbox/controls.ts';
import {chartPickAxesSchema} from '#/schemas/chartPicks.ts';

/*
 * Schemas.
 */

const sourceSchema = v.strictObject({
  axes: chartPickAxesSchema
});

/** @sideEffect Registers a native chart with the same retained broker as TypeScript charts. */
export function makeNativeChartPick(
  placer: ControlPlacer,
  options: Readonly<Record<string, unknown>>,
  bindingId: string = crypto.randomUUID()
): void {
  const {axes, ...given} = options;
  const parsed = v.safeParse(sourceSchema, {axes});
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
    isCurrent: () => true
  });
}
