import * as v from 'valibot';

import {prepareTableClone} from '#/sandbox/tableColumns.ts';
import type {LaneReply} from '#/sandbox/workerLane.ts';
import {chartPickAxesSchema} from '#/schemas/chartPicks.ts';
import type {ChartPickAxis} from '#/schemas/chartPicks.ts';

/** @sideEffect Reads Vega's actual scales on the runtime thread without blocking the Worker. */
export function requestVegaAxes(
  id: number,
  specJson: string,
  channels: readonly ('x' | 'y' | 'color')[]
): Promise<readonly ChartPickAxis[]> {
  const {port1, port2} = new MessageChannel();
  return new Promise((resolve, reject) => {
    port1.onmessage = (event: MessageEvent<unknown>) => {
      port1.close();
      const parsed = v.safeParse(
        v.union([v.strictObject({axes: chartPickAxesSchema}), v.strictObject({error: v.string()})]),
        event.data
      );
      if (!parsed.success) {
        reject(new Error('The runtime returned unreadable Vega-Lite axes.'));
      } else if ('error' in parsed.output) {
        reject(new Error(parsed.output.error));
      } else {
        resolve(parsed.output.axes);
      }
    };
    port1.onmessageerror = () => {
      port1.close();
      reject(new Error('The runtime could not send the Vega-Lite axes.'));
    };
    self.postMessage(
      prepareTableClone({
        type: 'chart-axes',
        id,
        specJson,
        channels: [...channels],
        port: port2
      } satisfies LaneReply),
      {transfer: [port2]}
    );
  });
}
