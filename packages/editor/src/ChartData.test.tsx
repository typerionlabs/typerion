import '#/index.css';
import type {
  ControlDescriptor,
  ControlValue,
  FigureValue,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';
import {RUNTIME_CHANNEL} from '@typerionlabs/runtime/schemas';
import axe from 'axe-core';
import {act, useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {ChartData} from '#/ChartData.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';

/*
 * Types.
 */

type Control = Extract<ControlDescriptor, {kind: 'chartPick'}>;
type Chart = Extract<FigureValue, {kind: 'vega-lite'}>;

type KeyboardPickCase = {
  mode: 'point' | 'points';
  role: 'radio' | 'checkbox';
  key: string;
  firstName: string;
  nextName: string;
  initial: Control['value'];
  first: Control['value'];
  next: Control['value'];
};

/*
 * Constants.
 */

/** A real sandbox frame loads its display page before it draws. */
const FRAME_TIMEOUT_MS = 30_000;
/** More rows than one page holds, so the table offers its search. */
const ROWS = [
  'zinc',
  'iron',
  'copper',
  'gold',
  'silver',
  'tin',
  'lead',
  'nickel',
  'cobalt',
  'chrome',
  'titanium'
].map(name => [name]);
const POINTS = Array.from({length: ROWS.length}, (_, index) => ({series: 0, index}));
const CONTROL: Control = {
  kind: 'chartPick',
  id: 2,
  label: undefined,
  bindingId: 'binding',
  axes: [{kind: 'points', channel: 'points', title: 'Rows'}],
  value: [{kind: 'all'}],
  rowCount: ROWS.length
};
const DATA: NonNullable<Chart['data']> = {
  columns: [{name: 'name', align: 'start'}],
  rows: ROWS,
  rowCount: ROWS.length,
  tableId: 1,
  pagePoints: POINTS
};
const FIGURE: Chart = {
  kind: 'vega-lite',
  specJson: '{}',
  pick: {controlId: 2, bindingId: 'binding', channels: ['points'], axes: CONTROL.axes},
  data: DATA
};

const KEYBOARD_PICKS: readonly KeyboardPickCase[] = [
  {
    mode: 'point',
    role: 'radio',
    key: '{ArrowDown}',
    firstName: 'Select iron',
    nextName: 'Select copper',
    initial: [{kind: 'all'}],
    first: [{kind: 'point', point: POINTS[1]!}],
    next: [{kind: 'point', point: POINTS[2]!}]
  },
  {
    mode: 'points',
    role: 'checkbox',
    key: ' ',
    firstName: 'Select zinc',
    nextName: 'Select zinc',
    initial: [{kind: 'all'}],
    first: [{kind: 'points', points: [POINTS[0]!]}],
    next: [{kind: 'all'}]
  }
];

/*
 * Tests.
 */

test('small charts expose picked only, and table picks do not become chart gestures', async () => {
  const query = createQuery({rowCount: 4});
  const onChange = vi.fn();
  const small = {
    ...FIGURE,
    data: {...DATA, rows: ROWS.slice(0, 4), rowCount: 4, pagePoints: POINTS.slice(0, 4)}
  };
  const screen = await render(<Harness query={query} figure={small} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  const only = screen.getByRole('checkbox', {name: 'Picked only'});
  await expect.element(only).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select zinc'}), {force: true});
  await expect.element(only).not.toBeDisabled();
  await expect.element(only).not.toBeChecked();
  await expect.element(screen.getByText('1 of 4 picked')).toBeVisible();
  expect(
    (await axe.run(screen.getByRole('group', {name: 'Table of cell metals'}).element())).violations
  ).toEqual([]);
});

test('restored values update checks without restricting rows; sorting preserves point identity', async () => {
  const query = createQuery();
  const onChange = vi.fn();
  const screen = await render(<Harness query={query} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Restore copper'}));
  await userEvent.click(screen.getByRole('button', {name: 'Show 1 picked'}));
  await expect.element(screen.getByRole('checkbox', {name: 'Select copper'})).toBeChecked();
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).not.toBeChecked();
  await userEvent.click(screen.getByRole('button', {name: 'name'}));
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select iron'}), {force: true});
  expect(onChange).toHaveBeenLastCalledWith({
    bindingId: 'binding',
    pick: [{kind: 'points', points: [POINTS[2], POINTS[1]]}]
  });
});

test('picked only retains an unchecked row until clear, and closing resets search', async () => {
  const query = createQuery();
  const onChange = vi.fn();
  const screen = await render(<Harness query={query} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Restore two'}));
  await userEvent.click(screen.getByRole('button', {name: 'Show 2 picked'}));
  await userEvent.click(screen.getByRole('checkbox', {name: 'Picked only'}), {force: true});
  await expect.element(screen.getByRole('checkbox', {name: 'Select copper'})).toBeChecked();
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select copper'}), {force: true});
  await expect.element(screen.getByRole('checkbox', {name: 'Select copper'})).not.toBeChecked();
  await userEvent.click(screen.getByRole('button', {name: 'Clear'}));
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).toBeDisabled();
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).toBeVisible();
  await userEvent.fill(screen.getByRole('searchbox'), 'gold');
  await vi.waitFor(() => expect(query.mock.calls.some(([, ask]) => ask.search === 'gold')).toBe(true));
  await userEvent.click(screen.getByRole('button', {name: 'Hide data'}));
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  expect(screen.getByRole('searchbox').element()).toHaveValue('');
});

test('a header refuses an oversized matching projection', async () => {
  const query = createQuery({omitMatchingPoints: true});
  const onChange = vi.fn();
  const screen = await render(<Harness query={query} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select all rows'}), {force: true});
  await expect
    .element(screen.getByText('Too many rows to pick at once. Narrow the filter first.'))
    .toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
});

test('a single-point chart uses radios and sends the projected point', async () => {
  const query = createQuery();
  const onChange = vi.fn();
  const control: Control = {...CONTROL, axes: [{kind: 'point', channel: 'point', title: 'Row'}]};
  const screen = await render(<Harness query={query} control={control} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).not.toBeInTheDocument();
  await expect.element(screen.getByText('0 of 6 picked')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('radio', {name: 'Select gold'}), {force: true});
  expect(onChange).toHaveBeenLastCalledWith({
    bindingId: 'binding',
    pick: [{kind: 'point', point: {series: 0, index: 3}}]
  });
  await expect.element(screen.getByRole('radio', {name: 'Select gold'})).toBeChecked();
  await expect
    .element(screen.getByRole('radiogroup', {name: 'Selected row of Table of cell metals'}))
    .toBeVisible();
  await expect.element(screen.getByText('1 of 6 picked')).not.toBeInTheDocument();
  expect(
    (await axe.run(screen.getByRole('group', {name: 'Table of cell metals', exact: true}).element()))
      .violations
  ).toEqual([]);
});

test('same-shape reruns keep search while querying the new table', async () => {
  const query = createQuery();
  const onChange = vi.fn();
  const screen = await render(<Harness query={query} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await userEvent.fill(screen.getByRole('searchbox'), 'gold');
  await vi.waitFor(() => expect(query.mock.calls.some(([, ask]) => ask.search === 'gold')).toBe(true));
  const next = {...FIGURE, data: {...DATA, tableId: 2}};
  await screen.rerender(<Harness query={query} figure={next} onChange={onChange} />);
  await vi.waitFor(() =>
    expect(
      query.mock.calls.some(([, ask]) => ask.search === 'gold' && ask.pointProjection?.tableId === 2)
    ).toBe(true)
  );
  expect(screen.getByRole('searchbox').element()).toHaveValue('gold');
});

test('a late page from an earlier chart table cannot replace its successor', async () => {
  const old = createDeferred<TablePage>();
  const base = createQuery();
  const query = vi.fn(async (cell: string, ask: TableQuery): Promise<TablePage> => {
    if (ask.pointProjection?.tableId === 1) {
      return old.promise;
    }
    return base(cell, ask);
  });
  const onChange = vi.fn();
  const screen = await render(<Harness query={query} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await vi.waitFor(() => expect(query).toHaveBeenCalled());
  const next = {...FIGURE, data: {...DATA, tableId: 2}};
  await screen.rerender(<Harness query={query} figure={next} onChange={onChange} />);
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).toBeVisible();
  await act(async () => {
    old.resolve({tableId: 1, rowCount: 1, rows: [['stale']], pagePoints: [{series: 0, index: 0}]});
    await old.promise;
  });
  await expect.element(screen.getByText('stale')).not.toBeInTheDocument();
});

test('chart gestures turn on picked only, but a manual off survives later gestures', async () => {
  const query = createQuery();
  const onChange = vi.fn();
  const screen = await render(<Harness query={query} onChange={onChange} />);
  await expect.element(screen.getByTitle('Figure of cell metals')).toBeInTheDocument();
  const frame = screen.getByTitle('Figure of cell metals').element() as HTMLIFrameElement;
  await vi.waitFor(() => {
    expect(frame.contentDocument?.URL).toBe(frame.src);
    expect(frame.contentDocument?.readyState).toBe('complete');
  });
  const script = frame.contentDocument!.createElement('script');
  script.textContent = `
    const bindingId = ${JSON.stringify(CONTROL.bindingId)};
    let revision = 0;
    function send(points) {
      window.parent.postMessage({
        channel: ${JSON.stringify(RUNTIME_CHANNEL)}, type: 'chart-pick',
        bindingId, revision: ++revision, pick: [{kind: 'points', points}]
      }, ${JSON.stringify(window.location.origin)});
    }
    requestAnimationFrame(() => send(${JSON.stringify([POINTS[1], POINTS[2]])}));
    window.addEventListener('message', event => {
      if (event.data.type === 'chart-data-test-pick') {
        send(event.data.points);
      }
    });
  `;
  frame.contentDocument!.body.append(script);
  await userEvent.click(screen.getByRole('button', {name: 'Show 2 picked'}));
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).toBeChecked();
  await userEvent.click(screen.getByRole('checkbox', {name: 'Picked only'}), {force: true});
  const frameWindow = frame.contentWindow;
  if (frameWindow === null) {
    throw new Error('The figure frame has no window.');
  }
  frameWindow.postMessage({type: 'chart-data-test-pick', points: [POINTS[3]]}, window.location.origin);
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).not.toBeChecked();
});

test('a programmatic clear retires the picked-only snapshot before another restored value', async () => {
  const screen = await render(<Harness query={createQuery()} onChange={vi.fn()} />);
  await userEvent.click(screen.getByRole('button', {name: 'Restore two'}));
  await userEvent.click(screen.getByRole('button', {name: 'Show 2 picked'}));
  await userEvent.click(screen.getByRole('checkbox', {name: 'Picked only'}), {force: true});
  await userEvent.click(screen.getByRole('button', {name: 'Clear programmatically'}));
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).toBeDisabled();
  await userEvent.click(screen.getByRole('button', {name: 'Restore copper'}));
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).not.toBeChecked();
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).toBeVisible();
});

test('an unrepresentable table explains the refusal on demand without querying partial rows', async () => {
  const query = createQuery();
  const dataError = 'A table shows at most 200 columns, and these rows have more.';
  const figure: Chart = {kind: 'vega-lite', specJson: '{}', dataError};
  const screen = await render(
    <ChartData
      cellName="wide"
      sandboxOrigin={window.location.origin}
      figure={figure}
      control={undefined}
      onQuery={query}
      onControlChange={vi.fn()}
    />
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
  await expect.element(screen.getByRole('alert')).toHaveTextContent(dataError);
  await userEvent.click(screen.getByRole('button', {name: 'Hide data'}));
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  expect(query).not.toHaveBeenCalled();
});

test('a reader sees no data control for a chart whose data the page cannot show', async () => {
  const figure: Chart = {kind: 'vega-lite', specJson: '{}', dataError: "This chart's data can't be shown."};
  const screen = await render(
    <ChartData
      cellName="read"
      sandboxOrigin={window.location.origin}
      figure={figure}
      figureMode="read"
      control={undefined}
      onQuery={createQuery()}
      onControlChange={vi.fn()}
    />
  );
  await expect.element(screen.getByTitle('Figure of cell read')).toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Show data'})).not.toBeInTheDocument();
});

test('a compatible new chart binding preserves an explicit picked-only view', async () => {
  const query = createQuery();
  const onControlChange = vi.fn();
  const control: Control = {...CONTROL, value: [{kind: 'points', points: [POINTS[1]!, POINTS[2]!]}]};
  const screen = await render(
    <ChartData
      cellName="metals"
      sandboxOrigin={window.location.origin}
      figure={FIGURE}
      control={control}
      onQuery={query}
      onControlChange={onControlChange}
    />
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show 2 picked'}));
  await userEvent.click(screen.getByRole('checkbox', {name: 'Picked only'}), {force: true});
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).not.toBeInTheDocument();
  const nextControl = {...control, bindingId: 'next-chart'};
  const figure: Chart = {
    ...FIGURE,
    data: {...DATA, tableId: 2},
    pick: {
      controlId: nextControl.id,
      bindingId: nextControl.bindingId,
      channels: ['points'],
      axes: nextControl.axes
    }
  };
  await screen.rerender(
    <ChartData
      cellName="metals"
      sandboxOrigin={window.location.origin}
      figure={figure}
      control={nextControl}
      onQuery={query}
      onControlChange={onControlChange}
    />
  );
  await expect.element(screen.getByRole('checkbox', {name: 'Picked only'})).toBeChecked();
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).not.toBeInTheDocument();
  expect(onControlChange).not.toHaveBeenCalled();
});

test('a pending projection retains its visible filtered page with selection unavailable', async () => {
  const base = createQuery();
  const pending = createDeferred<TablePage>();
  const query = vi.fn(async (cell: string, ask: TableQuery) => {
    if (ask.pointProjection?.only !== undefined) {
      return pending.promise;
    }
    return base(cell, ask);
  });
  const onChange = vi.fn();
  const control: Control = {...CONTROL, value: [{kind: 'points', points: [POINTS[1]!, POINTS[2]!]}]};
  const screen = await render(<Harness query={query} control={control} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Show 2 picked'}));
  await userEvent.fill(screen.getByRole('searchbox'), 'gold');
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('checkbox', {name: 'Picked only'}), {force: true});
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select gold'}), {force: true});
  expect(onChange).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('checkbox', {name: 'Select zinc'})).not.toBeInTheDocument();
  const ask = query.mock.calls.at(-1)?.[1];
  if (ask === undefined) {
    throw new Error('The picked-only view did not request its projection.');
  }
  const answer = await base('metals', ask);
  await act(async () => {
    pending.resolve(answer);
    await pending.promise;
  });
  await expect.element(screen.getByRole('checkbox', {name: 'Select gold'})).not.toBeInTheDocument();
  expect(screen.getByRole('searchbox').element()).toHaveValue('gold');
});

test('single-point rows cannot send old indices through a replacement binding, even after a failed query', async () => {
  const base = createQuery();
  const pending = createDeferred<TablePage | undefined>();
  const query = async (cell: string, ask: TableQuery): Promise<TablePage | undefined> => {
    if (ask.pointProjection?.tableId === 2) {
      return pending.promise;
    }
    return base(cell, ask);
  };
  const onControlChange = vi.fn();
  const control: Control = {
    ...CONTROL,
    axes: [{kind: 'point', channel: 'point', title: 'Row'}],
    value: [{kind: 'point', point: {series: 0, index: 1}}]
  };
  const initial: Chart = {
    ...FIGURE,
    pick: {controlId: control.id, bindingId: control.bindingId, channels: ['point'], axes: control.axes}
  };
  const screen = await render(
    <ChartData
      cellName="metals"
      sandboxOrigin={window.location.origin}
      figure={initial}
      control={control}
      onQuery={query}
      onControlChange={onControlChange}
    />
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show 1 picked'}));
  await expect.element(screen.getByRole('radio', {name: 'Select gold'})).toBeEnabled();
  const nextControl = {...control, bindingId: 'replacement'};
  const figure: Chart = {
    ...initial,
    data: {...DATA, rows: ROWS.toReversed(), tableId: 2},
    pick: {
      controlId: nextControl.id,
      bindingId: nextControl.bindingId,
      channels: ['point'],
      axes: nextControl.axes
    }
  };
  await screen.rerender(
    <ChartData
      cellName="metals"
      sandboxOrigin={window.location.origin}
      figure={figure}
      control={nextControl}
      onQuery={query}
      onControlChange={onControlChange}
    />
  );
  await userEvent.click(screen.getByRole('cell', {name: 'gold', exact: true}));
  expect(onControlChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('radio', {name: 'Select gold'}), {force: true});
  await userEvent.keyboard('{ArrowDown}');
  expect(onControlChange).not.toHaveBeenCalled();
  await act(async () => {
    pending.resolve(undefined);
    await pending.promise;
  });
  await userEvent.click(screen.getByRole('cell', {name: 'gold', exact: true}));
  expect(onControlChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('radio', {name: 'Select gold'}), {force: true});
  expect(onControlChange).not.toHaveBeenCalled();
});

test.each(KEYBOARD_PICKS)(
  'keyboard $mode rows retain focus while their pick page is pending',
  async sample => {
    const base = createQuery();
    const pending = createDeferred<TablePage>();
    const requested = createDeferred<TableQuery>();
    let isPagePending = false;
    const query = vi.fn(async (cell: string, ask: TableQuery) => {
      if (isPagePending) {
        requested.resolve(ask);
        return pending.promise;
      }
      return base(cell, ask);
    });
    const onControlChange = vi.fn(() => {
      isPagePending = true;
    });
    const control: Control = {...CONTROL, value: sample.initial};
    if (sample.mode === 'point') {
      control.axes = [{kind: 'point', channel: 'point', title: 'Row'}];
    }
    const initial: Chart = {
      ...FIGURE,
      pick: {
        controlId: control.id,
        bindingId: control.bindingId,
        channels: [sample.mode],
        axes: control.axes
      }
    };
    const screen = await render(
      <ChartData
        cellName="metals"
        sandboxOrigin={window.location.origin}
        figure={initial}
        control={control}
        onQuery={query}
        onControlChange={onControlChange}
      />
    );
    const disclosure = screen.getByRole('button', {name: /^Show/});
    await userEvent.click(disclosure);
    const first = screen.getByRole(sample.role, {name: 'Select zinc'});
    await expect.element(first).toBeEnabled();
    first.element().focus();
    await userEvent.keyboard(sample.key);
    expect(onControlChange).toHaveBeenLastCalledWith(control.id, {
      bindingId: control.bindingId,
      pick: sample.first
    });
    const nextControl: Control = {...control, value: sample.first};
    await screen.rerender(
      <ChartData
        cellName="metals"
        sandboxOrigin={window.location.origin}
        figure={initial}
        control={nextControl}
        onQuery={query}
        onControlChange={onControlChange}
      />
    );
    const ask = await requested.promise;
    const focused = screen.getByRole(sample.role, {name: sample.firstName});
    const frame = createDeferred<void>();
    requestAnimationFrame(() => frame.resolve());
    await frame.promise;
    expect(document.activeElement).toBe(focused.element());
    await act(async () => {
      pending.resolve(await base('metals', ask));
      await pending.promise;
    });
    expect(document.activeElement).toBe(focused.element());
    await userEvent.keyboard(sample.key);
    expect(onControlChange).toHaveBeenLastCalledWith(nextControl.id, {
      bindingId: nextControl.bindingId,
      pick: sample.next
    });
    expect(document.activeElement).toBe(screen.getByRole(sample.role, {name: sample.nextName}).element());
  }
);

/*
 * Helpers.
 */

function createQuery(options: {omitMatchingPoints?: boolean; rowCount?: number} = {}) {
  return vi.fn(async (_cell: string, query: TableQuery): Promise<TablePage> => {
    const only = query.pointProjection?.only;
    const filtered = POINTS.filter(point => {
      if (point.index >= (options.rowCount ?? POINTS.length)) {
        return false;
      }
      if (
        only !== undefined &&
        !only.some(item => item.series === point.series && item.index === point.index)
      ) {
        return false;
      }
      return ROWS[point.index]?.[0]?.includes(query.search) === true;
    });
    const sorted = filtered.toSorted((a, b) => {
      if (query.sorting.length === 0) {
        return a.index - b.index;
      }
      const order = (ROWS[a.index]?.[0] ?? '').localeCompare(ROWS[b.index]?.[0] ?? '');
      if (query.sorting[0]?.isDescending === true) {
        return -order;
      }
      return order;
    });
    const pagePoints = sorted.slice(query.pageIndex * query.pageSize, (query.pageIndex + 1) * query.pageSize);
    let rowPoints: TablePage['rowPoints'] = sorted;
    if (options.omitMatchingPoints === true) {
      rowPoints = undefined;
    }
    return {
      tableId: query.pointProjection?.tableId ?? 1,
      rowCount: sorted.length,
      rows: pagePoints.map(point => ROWS[point.index] ?? []),
      pagePoints,
      rowPoints
    };
  });
}

function Harness({
  query,
  control: initial = CONTROL,
  figure = FIGURE,
  onChange
}: {
  query: (cell: string, query: TableQuery) => Promise<TablePage>;
  control?: Control;
  figure?: Chart;
  onChange: (value: ControlValue) => void;
}) {
  const [control, setControl] = useState(initial);
  return (
    <>
      <button
        type="button"
        onClick={() => setControl({...control, value: [{kind: 'points', points: [{series: 0, index: 2}]}]})}
      >
        Restore copper
      </button>
      <button
        type="button"
        onClick={() =>
          setControl({
            ...control,
            value: [
              {
                kind: 'points',
                points: [
                  {series: 0, index: 1},
                  {series: 0, index: 2}
                ]
              }
            ]
          })
        }
      >
        Restore two
      </button>
      <button type="button" onClick={() => setControl({...control, value: [{kind: 'all'}]})}>
        Clear programmatically
      </button>
      <ChartData
        cellName="metals"
        sandboxOrigin={window.location.origin}
        figure={figure}
        control={control}
        onQuery={query}
        onControlChange={(_id, value) => {
          onChange(value);
          if (typeof value === 'object' && 'pick' in value) {
            setControl({...control, value: value.pick});
          }
        }}
      />
    </>
  );
}

test('a chart whose details are missing tells its author why and leaves a reader the figure alone', async () => {
  const note = "This chart's details can't be shown: its plotted geometry isn't supported.";
  const figure: FigureValue = {
    kind: 'svg',
    markup: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y="50">Plotted</text></svg>',
    marksError: note
  };
  for (const [figureMode, isNoted] of [
    ['edit', true],
    ['read', false]
  ] as const) {
    const screen = await render(
      <ChartData
        cellName={`noted-${figureMode}`}
        sandboxOrigin={`http://runnable.localhost:${SANDBOX_PORT}`}
        figure={figure}
        figureMode={figureMode}
        control={undefined}
        onQuery={createQuery()}
        onControlChange={vi.fn()}
      />
    );
    const frame = screen.getByTitle(`Figure of cell noted-${figureMode}`);
    await expect
      .poll(() => commands.readViewFrame(frame.selector), {timeout: FRAME_TIMEOUT_MS})
      .toMatchObject({bodyText: expect.stringContaining('Plotted')});
    const {bodyText} = await commands.readViewFrame(frame.selector);
    expect(bodyText.includes(note), figureMode).toBe(isNoted);
    await screen.unmount();
  }
});
