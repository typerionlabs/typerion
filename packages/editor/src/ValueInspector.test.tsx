import type {InspectedLevel, RuntimeLoad} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import type {CellRun} from '#/runStates.ts';
import {useValueInspection} from '#/valueInspection.ts';
import {ValueInspector} from '#/ValueInspector.tsx';

/*
 * Types.
 */

type Inspect = (
  cellName: string,
  exportName: string,
  path: readonly number[]
) => Promise<InspectedLevel | undefined>;

/*
 * Constants.
 */

const FORECAST = [
  {name: 'forecast', preview: '{city: "Seattle", hours: [Array(150)]}', isExpandable: true as const}
];

const TOP: InspectedLevel = {
  outcome: 'children',
  entries: [
    {label: 'city', preview: '"Seattle"'},
    {label: 'hours', preview: '[Array(150)]', isExpandable: true}
  ],
  totalCount: 2
};

const HOURS: InspectedLevel = {
  outcome: 'children',
  entries: [{label: '0', preview: '11.5'}],
  totalCount: 150
};

/*
 * Tests.
 */

test('only page-element exports receive a view note, not strings that resemble markup', async () => {
  const onInspect = vi.fn<Inspect>();
  const screen = await render(
    <Inspector
      revision={1}
      onInspect={onInspect}
      exports={[
        {name: 'chart', preview: '<svg>', isPageElement: true},
        {name: 'markup', preview: '"<svg>"'}
      ]}
    />
  );
  await expect
    .element(screen.getByText(/view\.append\(chart\)/))
    .toHaveTextContent(
      "This page element is not shown. In TypeScript, import {view} from 'typerion:view' and call view.append(chart). If the cell has no HTML tab, choose Add HTML view, then run the cell."
    );
  await expect.element(screen.getByText(/view\.append\(markup\)/)).not.toBeInTheDocument();
  expect(screen.container.querySelector('svg, form')).toBeNull();
  expect(onInspect).not.toHaveBeenCalled();
});

test('opens a level per press, asking the runtime for each by its path, and counts what a level left out', async () => {
  const onInspect = vi.fn<Inspect>(async (_cell, _name, path) => (path.length === 0 ? TOP : HOURS));
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);

  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));
  await userEvent.click(screen.getByRole('row', {name: /^hours/}));

  await expect.element(screen.getByText('… 149 more')).toBeVisible();
  expect(onInspect.mock.calls).toEqual([
    ['weather', 'forecast', []],
    ['weather', 'forecast', [1]]
  ]);
});

test('a rerun asks each open level again and keeps it open, and a gone level says so', async () => {
  const answers: InspectedLevel[] = [TOP, {outcome: 'gone'}];
  const onInspect = vi.fn<Inspect>(async () => answers.shift());
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));
  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();

  await screen.rerender(<Inspector revision={2} onInspect={onInspect} />);

  await expect
    .element(screen.getByText('This value is no longer available. Run the cell again.'))
    .toBeVisible();
  await expect.element(screen.getByRole('row', {name: /^forecast/})).toHaveAttribute('aria-expanded', 'true');
  expect(onInspect).toHaveBeenCalledTimes(2);
});

test('a recorded value opened before its cell runs says so, then fills in once the cell runs', async () => {
  const onInspect = vi.fn<Inspect>(async () => undefined);
  const screen = await render(<Inspector revision={0} onInspect={onInspect} />);
  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));
  await expect.element(screen.getByText('Opens once the notebook runs.')).toBeVisible();

  onInspect.mockImplementation(async () => TOP);
  await screen.rerender(<Inspector revision={1} onInspect={onInspect} />);

  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
  await expect.element(screen.getByText('Opens once the notebook runs.')).not.toBeInTheDocument();
});

test('a question the runtime let go says so, and asks again once its row opens again', async () => {
  const onInspect = vi.fn<Inspect>(async () => undefined);
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  const forecast = screen.getByRole('row', {name: /^forecast/});
  await userEvent.click(forecast);
  await expect
    .element(screen.getByText(/Close it and open it again/))
    .toHaveTextContent('This value didn’t load. Close it and open it again.');

  onInspect.mockImplementation(async () => TOP);
  await userEvent.click(forecast);
  await userEvent.click(forecast);

  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
  expect(onInspect).toHaveBeenCalledTimes(2);
});

test('a rerun asks again only for the levels shown, not under a closed row or a dropped export', async () => {
  const onInspect = vi.fn<Inspect>(async (_cell, _name, path) => (path.length === 0 ? TOP : HOURS));
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  const forecast = screen.getByRole('row', {name: /^forecast/});
  await userEvent.click(forecast);
  await userEvent.click(screen.getByRole('row', {name: /^hours/}));
  await expect.element(screen.getByText('… 149 more')).toBeVisible();
  await userEvent.click(forecast);
  onInspect.mockClear();

  await screen.rerender(<Inspector revision={2} onInspect={onInspect} />);
  await screen.rerender(<Inspector revision={3} onInspect={onInspect} exports={[]} />);

  expect(onInspect).not.toHaveBeenCalled();
});

test('a value open before a run that shows no exports is open again once the cell shows them', async () => {
  const onInspect = vi.fn<Inspect>(async () => TOP);
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));
  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();

  await screen.rerender(<Inspector revision={1} onInspect={onInspect} exports={[]} />);
  await screen.rerender(<Inspector revision={2} onInspect={onInspect} />);

  await expect.element(screen.getByRole('row', {name: /^forecast/})).toHaveAttribute('aria-expanded', 'true');
  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
});

test('a level opened while the runtime loads waits for it, then asks again once it is ready', async () => {
  const onInspect = vi.fn<Inspect>(async () => undefined);
  const screen = await render(<Inspector revision={1} onInspect={onInspect} runtimeLoad="loading" />);
  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));
  await expect.element(screen.getByText('Opens once the notebook runs.')).toBeVisible();

  onInspect.mockImplementation(async () => TOP);
  await screen.rerender(<Inspector revision={1} onInspect={onInspect} runtimeLoad="ready" />);

  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
});

test("an earlier run's late answer never takes the place of a later run's, answered or not", async () => {
  const earlier = createDeferred<InspectedLevel | undefined>();
  const onInspect = vi.fn<Inspect>(() => earlier.promise);
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));
  onInspect.mockImplementation(async () => undefined);
  await screen.rerender(<Inspector revision={2} onInspect={onInspect} />);
  await expect.element(screen.getByText(/Close it and open it again/)).toBeVisible();

  earlier.resolve(TOP);
  await new Promise(resolve => requestAnimationFrame(resolve));

  await expect.element(screen.getByText(/Close it and open it again/)).toBeVisible();
  expect(screen.getByRole('row', {name: /^city/}).query()).toBeNull();
});

test('a level asked again while its question is still out asks once', async () => {
  const onInspect = vi.fn<Inspect>(() => new Promise(() => undefined));
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  const forecast = screen.getByRole('row', {name: /^forecast/});

  await userEvent.click(forecast);
  await userEvent.click(forecast);
  await userEvent.click(forecast);

  expect(onInspect).toHaveBeenCalledTimes(1);
});

test('a level waiting on a runtime that could not load says it cannot open, not that it will', async () => {
  const onInspect = vi.fn<Inspect>(async () => undefined);
  const screen = await render(<Inspector revision={1} onInspect={onInspect} runtimeLoad="unreachable" />);

  await userEvent.click(screen.getByRole('row', {name: /^forecast/}));

  await expect
    .element(screen.getByText('This notebook couldn’t run, so this value can’t open.'))
    .toBeVisible();
});

test('a question that fails asks again once its row opens again', async () => {
  const onInspect = vi.fn<Inspect>(async () => {
    throw new Error('The runtime went away.');
  });
  const screen = await render(<Inspector revision={1} onInspect={onInspect} />);
  const forecast = screen.getByRole('row', {name: /^forecast/});
  await userEvent.click(forecast);
  await expect.element(screen.getByText(/Close it and open it again/)).toBeVisible();

  onInspect.mockImplementation(async () => TOP);
  await userEvent.click(forecast);
  await userEvent.click(forecast);

  await expect.element(screen.getByRole('row', {name: /^city/})).toBeVisible();
});

/*
 * Helpers.
 */

function Inspector({
  revision,
  onInspect,
  exports = FORECAST,
  runtimeLoad = 'ready'
}: {
  revision: number;
  onInspect: Inspect;
  exports?: CellRun['exports'];
  runtimeLoad?: RuntimeLoad;
}) {
  const inspection = useValueInspection(onInspect, runtimeLoad);
  // As a cell's output does, which shows no inspector while a run shows no exports.
  if (exports.length === 0) {
    return undefined;
  }
  return (
    <ValueInspector
      cellName="weather"
      run={{exports, completedRevision: revision}}
      label="Exports of cell weather"
      inspection={inspection}
    />
  );
}
