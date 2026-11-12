import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {OPTION_LIST_AXE_CONFIG} from '#/multiSelect.fixture.ts';
import {MultiSelect} from '#/MultiSelect.tsx';
import type {MultiSelectProps} from '#/MultiSelect.tsx';
import type {MultiSelection, MultiSelectOption} from '#/multiSelection.ts';
import {emulateTouchScreen} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const PLANETS: readonly MultiSelectOption[] = [
  {value: 'mercury', label: 'Mercury'},
  {value: 'venus', label: 'Venus'},
  {value: 'earth', label: 'Earth'}
];

/** Past the pills' count, so the options sit behind a button, two of them with the same label. */
const MOONS: readonly MultiSelectOption[] = [
  'Moon',
  'Phobos',
  'Deimos',
  'Io',
  'Europa',
  'Ganymede',
  'Callisto',
  'Titan',
  'Rhea',
  'Iapetus',
  'Dione',
  'Triton',
  'Triton'
].map((label, index) => ({value: `moon-${index}`, label}));

/** Longer than the narrow box below. */
const LONG_MOON = 'The moon that orbits farthest out, past every ring';

const NARROW_WIDTH = 160;

/** A small button's one-line height, `control.sm`. */
const SMALL_BUTTON_PX = 28;

const STAR_COUNT = 100_000;

const STARS: readonly MultiSelectOption[] = Array.from({length: STAR_COUNT}, (_, index) => ({
  value: `star-${index}`,
  label: `Star ${index + 1}`
}));

/** Far fewer than the 100,000 stars, as many as a window of rows holds, and some to spare. */
const MOST_DRAWN_ROWS = 60;

/** A row past the first window's rows, so reaching it means the list scrolled. */
const FAR_ROW = 80;

/*
 * Tests.
 */

afterEach(() => {
  axe.reset();
});

test('a long picked label stays on one line in its button and ends in an ellipsis', async () => {
  const options = [...MOONS, {value: 'long', label: LONG_MOON}];
  const screen = await render(
    <div style={{width: `${NARROW_WIDTH}px`}}>
      <MultiSelect label="Moons" options={options} selected={['long']} onChange={() => undefined} />
    </div>
  );
  const trigger = screen.getByRole('button', {name: `Moons: ${LONG_MOON}`}).element();
  const text = trigger.querySelector('span');
  expect(trigger.getBoundingClientRect().width).toBeLessThanOrEqual(NARROW_WIDTH);
  expect(trigger.getBoundingClientRect().height).toBe(SMALL_BUTTON_PX);
  expect(text === null ? undefined : getComputedStyle(text).textOverflow).toBe('ellipsis');
  expect(text === null ? 0 : text.scrollWidth).toBeGreaterThan(text?.clientWidth ?? 0);
});

test('options within `maxPills` are pills, picked one by one as a list even when all are', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <KeptSelection label="Planets" options={PLANETS} selected={['venus']} onChange={onChange} />
  );

  await userEvent.click(screen.getByRole('checkbox', {name: 'Mercury'}));
  await userEvent.click(screen.getByRole('checkbox', {name: 'Earth'}));
  expect(onChange).toHaveBeenLastCalledWith(['mercury', 'venus', 'earth']);

  await expect.element(screen.getByRole('button')).not.toBeInTheDocument();
});

test('`all` checks every pill, and a raised `maxPills` keeps many options as pills', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <MultiSelect label="Moons" options={MOONS} selected="all" onChange={onChange} maxPills={MOONS.length} />
  );

  await userEvent.click(screen.getByRole('checkbox', {name: 'Moon'}));

  expect(onChange).toHaveBeenLastCalledWith(MOONS.slice(1).map(moon => moon.value));
});

test('many options open from the keyboard into a search, whose arrow keys and Enter flip a row', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <KeptSelection label="Moons" options={MOONS} selected="all" onChange={onChange} />
  );
  await userEvent.keyboard('{Tab}');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('searchbox', {name: 'Search Moons'})).toHaveFocus();
  await userEvent.keyboard('trit');
  await expect.element(screen.getByRole('option', {name: 'Moon'})).not.toBeInTheDocument();
  expect(screen.getByRole('option', {name: 'Triton'}).elements()).toHaveLength(2);
  await userEvent.keyboard('{ArrowDown}');
  await userEvent.keyboard('{Enter}');

  expect(onChange).toHaveBeenLastCalledWith(
    MOONS.map(moon => moon.value).filter(value => value !== 'moon-12')
  );
  await expect.element(screen.getByRole('searchbox')).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Moons: 12 selected'})).toHaveFocus();
});

test('"Select all" and "Clear" act on the search\'s matches, and on every option, as `all`, with none', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <KeptSelection label="Moons" options={MOONS} selected={['moon-0']} onChange={onChange} />
  );

  await userEvent.click(screen.getByRole('button', {name: 'Moons: Moon'}));
  await userEvent.keyboard('trit');
  await userEvent.click(screen.getByRole('button', {name: 'Select all'}));
  expect(onChange).toHaveBeenLastCalledWith(['moon-0', 'moon-11', 'moon-12']);
  await userEvent.click(screen.getByRole('button', {name: 'Clear'}));
  expect(onChange).toHaveBeenLastCalledWith(['moon-0']);

  await userEvent.clear(screen.getByRole('searchbox'));
  await userEvent.click(screen.getByRole('button', {name: 'Select all'}));
  expect(onChange).toHaveBeenLastCalledWith('all');
});

test('100,000 options draw only a window of rows, and a search finds the last', async () => {
  const screen = await render(
    <KeptSelection label="Stars" options={STARS} selected={[]} onChange={() => undefined} />
  );

  await userEvent.click(screen.getByRole('button', {name: 'Stars: None'}));
  await expect.element(screen.getByRole('option', {name: 'Star 1', exact: true})).toBeVisible();
  expect(screen.getByRole('option').elements().length).toBeLessThan(MOST_DRAWN_ROWS);
  axe.configure(OPTION_LIST_AXE_CONFIG);
  expect((await axe.run(screen.getByRole('dialog').element())).violations).toEqual([]);

  await userEvent.keyboard(`Star ${STAR_COUNT}`);
  await expect.element(screen.getByRole('option', {name: `Star ${STAR_COUNT}`})).toBeVisible();
  await userEvent.click(screen.getByRole('option', {name: `Star ${STAR_COUNT}`}));
  await expect
    .element(screen.getByRole('button', {name: `Stars: Star ${STAR_COUNT}`, includeHidden: true}))
    .toBeInTheDocument();
});

test('from the search, the arrow keys reach a row far past the first window, scroll it in and name it', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <KeptSelection label="Stars" options={STARS} selected={[]} onChange={onChange} />
  );
  const farRow = `Star ${FAR_ROW}`;

  await userEvent.click(screen.getByRole('button', {name: 'Stars: None'}));
  const search = screen.getByRole('searchbox');
  await expect.element(search).toHaveFocus();
  await expect.element(screen.getByRole('option', {name: farRow, exact: true})).not.toBeInTheDocument();
  for (let press = 0; press < FAR_ROW; press++) {
    await userEvent.keyboard('{ArrowDown}');
  }

  const option = screen.getByRole('option', {name: farRow, exact: true});
  await expect.element(option).toBeInTheDocument();
  expect(search.element().getAttribute('aria-activedescendant')).toBe(option.element().id);
  const row = option.element().getBoundingClientRect();
  const list = screen.getByRole('listbox').element().getBoundingClientRect();
  expect(row.top >= list.top && row.bottom <= list.bottom).toBe(true);
  await userEvent.keyboard('{Enter}');
  expect(onChange).toHaveBeenLastCalledWith([`star-${FAR_ROW - 1}`]);
  await expect.element(search).toHaveFocus();
});

test('a disabled multi-select opens nothing, as pills or as a list', async () => {
  const screen = await render(
    <>
      <MultiSelect label="Planets" options={PLANETS} selected="all" onChange={() => undefined} isDisabled />
      <MultiSelect label="Moons" options={MOONS} selected="all" onChange={() => undefined} isDisabled />
    </>
  );

  await expect.element(screen.getByRole('checkbox', {name: 'Venus'})).toBeDisabled();
  await expect.element(screen.getByRole('button', {name: 'Moons: All'})).toBeDisabled();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('on a touch screen the list opens without focusing the search, so no keyboard covers it', async () => {
  await emulateTouchScreen();
  const screen = await render(
    <KeptSelection label="Moons" options={MOONS} selected="all" onChange={() => undefined} />
  );

  await userEvent.click(screen.getByRole('button', {name: 'Moons: All'}));

  await expect.element(screen.getByRole('dialog')).toBeVisible();
  await expect.element(screen.getByRole('searchbox')).not.toHaveFocus();
});

test('a value none of the options has shows as unpicked, and a repeated value says so', async () => {
  const screen = await render(
    <MultiSelect label="Moons" options={MOONS} selected={['pluto', 'moon-1']} onChange={() => undefined} />
  );

  await expect.element(screen.getByRole('button', {name: 'Moons: Phobos'})).toBeVisible();
  await expect(
    render(
      <MultiSelect
        label="Moons"
        options={[...MOONS, {value: 'moon-0', label: 'Luna'}]}
        selected="all"
        onChange={() => undefined}
      />
    )
  ).rejects.toThrow('"Moons" has the option value "moon-0" more than once.');
  await expect(
    render(
      <MultiSelect label="Moons" options={MOONS} selected="all" onChange={() => undefined} maxPills={2.5} />
    )
  ).rejects.toThrow('"Moons" needs a whole number of pills, such as 10, not 2.5.');
});

test('disabling an open list closes it, and no row, Select all or Clear pressed then lands', async () => {
  const onChange = vi.fn();
  const moons = (isDisabled: boolean) => (
    <MultiSelect
      label="Moons"
      options={MOONS}
      selected={['moon-0']}
      onChange={onChange}
      isDisabled={isDisabled}
    />
  );
  const screen = await render(moons(false));
  await userEvent.click(screen.getByRole('button', {name: /Moons/}));
  await userEvent.keyboard('Pho');
  const pressed = [
    screen.getByRole('option', {name: 'Phobos'}).element(),
    screen.getByRole('button', {name: 'Select all'}).element(),
    screen.getByRole('button', {name: 'Clear'}).element()
  ] as HTMLElement[];

  await screen.rerender(moons(true));
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  for (const element of pressed) {
    element.click();
  }
  await screen.rerender(moons(false));

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

test('a disabled list needs no callback, and its button opens nothing', async () => {
  const screen = await render(<MultiSelect label="Moons" options={MOONS} selected="all" isDisabled />);

  await expect.element(screen.getByRole('button', {name: /Moons/})).toBeDisabled();
});

/*
 * Helpers.
 */

/** The selection, kept as a page keeps it, with each change also told to `onChange`. */
function KeptSelection({
  selected,
  onChange,
  ...props
}: MultiSelectProps & {onChange: (selected: MultiSelection) => void}) {
  const [shownSelection, setShownSelection] = useState<MultiSelection>(selected);
  return (
    <MultiSelect
      {...props}
      selected={shownSelection}
      onChange={next => {
        setShownSelection(next);
        onChange(next);
      }}
    />
  );
}
