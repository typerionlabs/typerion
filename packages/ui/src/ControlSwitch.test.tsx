import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {ControlSwitch} from '#/ControlSwitch.tsx';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';

/*
 * Tests.
 */

test('a switch flipped before the page hydrates shows it at once and keeps it once live', async () => {
  const server = renderOnServer(<Iced />);
  const track = queryServerElement<HTMLElement>(server.container, 'label > span:last-child');
  const offColor = getComputedStyle(track).backgroundColor;

  await userEvent.click(page.getByText('Iced', {exact: true}));
  expect(getComputedStyle(track).backgroundColor).not.toBe(offColor);
  await server.hydrate();

  await expect.element(page.getByRole('switch', {name: 'Iced'})).toBeChecked();
  await expect.element(page.getByText('Served iced', {exact: true})).toBeVisible();
});

test('a switch flipped twice before the page hydrates stays as it was', async () => {
  const server = renderOnServer(<Iced />);

  await userEvent.click(page.getByText('Iced', {exact: true}));
  await userEvent.click(page.getByText('Iced', {exact: true}));
  await server.hydrate();

  await expect.element(page.getByRole('switch', {name: 'Iced'})).not.toBeChecked();
  await expect.element(page.getByText('Served hot', {exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

function Iced() {
  const [isIced, setIsIced] = useState(false);
  return (
    <>
      <ControlSwitch label="Iced" isSelected={isIced} onChange={setIsIced} />
      <output>{isIced ? 'Served iced' : 'Served hot'}</output>
    </>
  );
}
