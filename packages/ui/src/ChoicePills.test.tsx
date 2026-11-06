import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';

/*
 * Constants.
 */

const PLANETS: readonly PillOption[] = [
  {value: 'mercury', label: 'Mercury'},
  {value: 'venus', label: 'Venus'},
  {value: 'earth', label: 'Earth'}
];

/*
 * Tests.
 */

test('single pills read as one group, and the arrow keys pick the pill they move to', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <ChoicePills selectionMode="single" label="Planet" options={PLANETS} value="venus" onChange={onChange} />
  );

  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('radio', {name: 'Venus'})).toHaveFocus();
  await userEvent.keyboard('{ArrowRight}');

  expect(onChange).toHaveBeenLastCalledWith('earth');
});

test("multiple pills each turn on and off, and the picks go back in the options' order", async () => {
  const onChange = vi.fn();
  const screen = await render(
    <ChoicePills
      selectionMode="multiple"
      label="Planets"
      options={PLANETS}
      value={['earth']}
      onChange={onChange}
    />
  );

  await userEvent.click(screen.getByRole('checkbox', {name: 'Mercury'}));
  expect(onChange).toHaveBeenLastCalledWith(['mercury', 'earth']);

  await userEvent.click(screen.getByRole('checkbox', {name: 'Earth'}));
  expect(onChange).toHaveBeenLastCalledWith([]);
});

test('pills whose value is none of their options say so', async () => {
  await expect(
    render(
      <ChoicePills
        selectionMode="multiple"
        label="Planets"
        options={PLANETS}
        value={['pluto']}
        onChange={() => undefined}
      />
    )
  ).rejects.toThrow('"pluto" is none of the options of "Planets".');
});

test('a pick made before the page hydrates survives hydration, for one pill or several', async () => {
  const server = renderOnServer(<PlanetPicks />);

  await userEvent.click(page.getByRole('radio', {name: 'Earth'}));
  await userEvent.click(page.getByRole('checkbox', {name: 'Mercury'}));
  await userEvent.click(page.getByRole('checkbox', {name: 'Venus'}));
  await server.hydrate();

  await expect.element(page.getByRole('radio', {name: 'Earth'})).toBeChecked();
  await expect.element(page.getByRole('checkbox', {name: 'Mercury'})).toBeChecked();
  await expect.element(page.getByRole('checkbox', {name: 'Venus'})).not.toBeChecked();
  await expect.element(page.getByText('Picked mercury', {exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

/** One pick and several, each kept as a page keeps it, the several also written out. */
function PlanetPicks() {
  const [planet, setPlanet] = useState('venus');
  const [planets, setPlanets] = useState<readonly string[]>(['venus']);
  return (
    <>
      <ChoicePills
        selectionMode="single"
        label="Planet"
        options={PLANETS}
        value={planet}
        onChange={setPlanet}
      />
      <ChoicePills
        selectionMode="multiple"
        label="Planets"
        options={PLANETS}
        value={planets}
        onChange={setPlanets}
      />
      <p>Picked {planets.join(' ')}</p>
    </>
  );
}
