import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';
import {playGlyph} from '#/glyphs.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateTouchScreen} from '#/pointer.fixture.ts';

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

test("an option's icon sits beside its words on their line, a little apart from them", async () => {
  const screen = await render(
    <ChoicePills
      selectionMode="single"
      label="Clock"
      options={[{value: 'go', label: 'Go', icon: playGlyph}]}
      value="go"
      onChange={() => undefined}
    />
  );
  const face = screen.getByText('Go').element();
  const icon = face.querySelector('svg')!.getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(face.lastChild!);
  const text = words.getBoundingClientRect();

  expect(icon.bottom > text.top && icon.top < text.bottom).toBe(true);
  expect(text.left - icon.right).toBeCloseTo(0.375 * Number.parseFloat(getComputedStyle(face).fontSize), 0);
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

test('disabled pills need no callback, read as faded on a touch screen, and a tap picks nothing', async () => {
  await emulateTouchScreen();
  const onChange = vi.fn();
  const screen = await render(
    <>
      <ChoicePills selectionMode="single" label="Planet" options={PLANETS} value="venus" isDisabled />
      <ChoicePills
        selectionMode="multiple"
        label="Planets"
        options={PLANETS}
        value={['earth']}
        isDisabled
        onChange={onChange}
      />
    </>
  );

  await expect.element(screen.getByRole('radio', {name: 'Venus'})).toBeDisabled();
  await userEvent.click(screen.getByText('Mercury').nth(1), {force: true});
  await expect.element(screen.getByRole('checkbox', {name: 'Mercury'})).not.toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  for (const group of screen.getByRole('group').elements()) {
    expect(Number(getComputedStyle(group).opacity)).toBeLessThan(1);
  }
});

test('picks made before the page hydrates disabled are dropped, and enabling never replays them', async () => {
  const server = renderOnServer(<PlanetPicks isDisabledAtStart />);
  const groups = server.container.querySelectorAll('fieldset');

  // The head script skips a disabled control, so the pills take the picks as if enabled in between.
  for (const group of groups) {
    group.disabled = false;
  }
  await userEvent.click(page.getByRole('radio', {name: 'Earth'}));
  await userEvent.click(page.getByRole('checkbox', {name: 'Mercury'}));
  for (const group of groups) {
    group.disabled = true;
  }
  await server.hydrate();
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));

  await expect.element(page.getByRole('radio', {name: 'Venus'})).toBeChecked();
  await expect.element(page.getByRole('checkbox', {name: 'Mercury'})).not.toBeChecked();
  await expect.element(page.getByText('Picked venus', {exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

/**
 * One pick and several, each kept as a page keeps it, the several also written out. Disabled at the
 * start, they wait for Enable.
 */
function PlanetPicks({isDisabledAtStart = false}: {isDisabledAtStart?: boolean}) {
  const [planet, setPlanet] = useState('venus');
  const [planets, setPlanets] = useState<readonly string[]>(['venus']);
  const [isDisabled, setIsDisabled] = useState(isDisabledAtStart);
  return (
    <>
      <button type="button" onClick={() => setIsDisabled(false)}>
        Enable
      </button>
      <ChoicePills
        selectionMode="single"
        label="Planet"
        options={PLANETS}
        value={planet}
        onChange={setPlanet}
        isDisabled={isDisabled}
      />
      <ChoicePills
        selectionMode="multiple"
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
