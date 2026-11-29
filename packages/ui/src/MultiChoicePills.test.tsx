import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import type {PillOption} from '#/ChoicePills.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {MultiChoicePills} from '#/MultiChoicePills.tsx';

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

test("multiple pills each turn on and off, and the picks go back in the options' order", async () => {
  const onChange = vi.fn();
  const screen = await render(
    <MultiChoicePills label="Planets" options={PLANETS} value={['earth']} onChange={onChange} />
  );
  await expect.element(screen.getByRole('group', {name: 'Planets'})).toBeVisible();
  await userEvent.click(screen.getByRole('checkbox', {name: 'Mercury'}));
  expect(onChange).toHaveBeenLastCalledWith(['mercury', 'earth']);
  await userEvent.click(screen.getByRole('checkbox', {name: 'Earth'}));
  expect(onChange).toHaveBeenLastCalledWith([]);
});

test('pills whose value is none of their options say so', async () => {
  await expect(
    render(
      <MultiChoicePills label="Planets" options={PLANETS} value={['pluto']} onChange={() => undefined} />
    )
  ).rejects.toThrow('"pluto" is none of the options of "Planets".');
});

test('every checkbox flipped before hydration is adopted in option order', async () => {
  const server = renderOnServer(<PlanetPicks />);
  await userEvent.click(page.getByRole('checkbox', {name: 'Mercury'}));
  await userEvent.click(page.getByRole('checkbox', {name: 'Venus'}));
  await server.hydrate();
  await expect.element(page.getByRole('checkbox', {name: 'Mercury'})).toBeChecked();
  await expect.element(page.getByRole('checkbox', {name: 'Venus'})).not.toBeChecked();
  await expect.element(page.getByText('Picked mercury', {exact: true})).toBeVisible();
});

test('disabled early checkbox picks are consumed, so enabling never replays them', async () => {
  const server = renderOnServer(<PlanetPicks isDisabledAtStart />);
  const group = server.container.querySelector('fieldset')!;
  // Simulate a pick queued before this control became disabled.
  group.disabled = false;
  await userEvent.click(page.getByRole('checkbox', {name: 'Mercury'}));
  group.disabled = true;
  await server.hydrate();
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));
  await expect.element(page.getByRole('checkbox', {name: 'Mercury'})).not.toBeChecked();
  await expect.element(page.getByText('Picked venus', {exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

function PlanetPicks({isDisabledAtStart = false}: {isDisabledAtStart?: boolean}) {
  const [planets, setPlanets] = useState<readonly string[]>(['venus']);
  const [isDisabled, setIsDisabled] = useState(isDisabledAtStart);
  return (
    <>
      <button type="button" onClick={() => setIsDisabled(false)}>
        Enable
      </button>
      <MultiChoicePills
        label="Planets"
        options={PLANETS}
        value={planets}
        onChange={setPlanets}
        isDisabled={isDisabled}
      />
      <p>Picked {planets.join(' ')}</p>
    </>
  );
}
