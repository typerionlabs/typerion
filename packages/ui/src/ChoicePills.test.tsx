import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';
import {playGlyph} from '#/glyphs.tsx';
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
    <ChoicePills label="Planet" options={PLANETS} value="venus" onChange={onChange} />
  );

  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('radio', {name: 'Venus'})).toHaveFocus();
  await userEvent.keyboard('{ArrowRight}');

  expect(onChange).toHaveBeenLastCalledWith('earth');
});

test("an option's icon sits beside its words on their line, a little apart from them", async () => {
  const screen = await render(
    <ChoicePills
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

test('a radio picked before hydration survives hydration', async () => {
  const server = renderOnServer(<PlanetPicks />);

  await userEvent.click(page.getByRole('radio', {name: 'Earth'}));
  await server.hydrate();

  await expect.element(page.getByRole('radio', {name: 'Earth'})).toBeChecked();
});

test('picks made before the page hydrates disabled are dropped, and enabling never replays them', async () => {
  const server = renderOnServer(<PlanetPicks isDisabledAtStart />);
  const groups = server.container.querySelectorAll('fieldset');

  // The head script skips a disabled control, so the pills take the picks as if enabled in between.
  for (const group of groups) {
    group.disabled = false;
  }
  await userEvent.click(page.getByRole('radio', {name: 'Earth'}));
  for (const group of groups) {
    group.disabled = true;
  }
  await server.hydrate();
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));

  await expect.element(page.getByRole('radio', {name: 'Venus'})).toBeChecked();
});

/*
 * Helpers.
 */

function PlanetPicks({isDisabledAtStart = false}: {isDisabledAtStart?: boolean}) {
  const [planet, setPlanet] = useState('venus');
  const [isDisabled, setIsDisabled] = useState(isDisabledAtStart);
  return (
    <>
      <button type="button" onClick={() => setIsDisabled(false)}>
        Enable
      </button>
      <ChoicePills
        label="Planet"
        options={PLANETS}
        value={planet}
        onChange={setPlanet}
        isDisabled={isDisabled}
      />
    </>
  );
}
