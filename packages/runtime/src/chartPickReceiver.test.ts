import {expect, test, vi} from 'vitest';

import {createChartPickReceiver} from '#/chartPickReceiver.ts';
import type {ControlDescriptor} from '#/schemas/controls.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';

const CONTROL: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
  kind: 'chartPick',
  id: 2,
  label: 'Kinds',
  bindingId: 'first',
  axes: [{kind: 'category', channel: 'color', title: 'Kind', categories: ['A', 'B'], isOrdered: false}],
  value: [{kind: 'all'}]
};

test.each(['live', 'recorded'] as const)(
  '%s selections reject stale revisions and foreign categories',
  source => {
    const picks = vi.fn();
    const receive = createChartPickReceiver(source, picks);
    const header =
      source === 'live'
        ? {type: 'chart-pick', bindingId: CONTROL.bindingId}
        : {type: 'recorded-legend-pick', controlId: CONTROL.id};
    const message = {
      channel: RUNTIME_CHANNEL,
      ...header,
      revision: 1,
      pick: [{kind: 'categories', categories: ['A']}]
    };
    receive(message, CONTROL);
    receive({...message, pick: [{kind: 'all'}]}, CONTROL);
    receive({...message, revision: 2, pick: [{kind: 'categories', categories: ['outside']}]}, CONTROL);
    receive({...message, revision: 2, pick: [{kind: 'all'}]}, CONTROL);
    expect(picks.mock.calls).toEqual([[[{kind: 'categories', categories: ['A']}]], [[{kind: 'all'}]]]);
  }
);

test('a replacement live binding starts its own revision without accepting a retired binding', () => {
  const picks = vi.fn();
  const receive = createChartPickReceiver('live', picks);
  const message = {
    channel: RUNTIME_CHANNEL,
    type: 'chart-pick',
    bindingId: CONTROL.bindingId,
    revision: 8,
    pick: [{kind: 'all'}]
  };
  receive(message, CONTROL);
  const current = {...CONTROL, bindingId: 'current'};
  receive(message, current);
  receive(
    {...message, bindingId: current.bindingId, revision: 1, pick: [{kind: 'categories', categories: ['B']}]},
    current
  );
  expect(picks.mock.calls).toEqual([[[{kind: 'all'}]], [[{kind: 'categories', categories: ['B']}]]]);
});
