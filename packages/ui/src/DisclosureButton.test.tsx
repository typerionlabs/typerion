import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {DisclosureButton} from '#/DisclosureButton.tsx';
import {Link} from '#/Link.tsx';

/*
 * Constants.
 */

const PANEL_ID = 'day-options';

/*
 * Tests.
 */

test('a disclosure names what it shows only while it shows it, and says whether it is open', async () => {
  const screen = await render(<Options isSet={false} />);
  const trigger = screen.getByRole('button', {name: 'Options for column day'});

  await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect.element(trigger).not.toHaveAttribute('aria-controls');
  await userEvent.click(trigger);

  await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect.element(trigger).toHaveAttribute('aria-controls', PANEL_ID);
  await expect.element(screen.getByRole('group', {name: 'Column day'})).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test("a disclosure's glyph is muted at rest, and takes the accent while open or while what it shows is set", async () => {
  const screen = await render(
    <>
      <Options isSet={false} />
      <Options isSet />
      <Link href="#accent">Accent</Link>
    </>
  );
  const [atRest, set] = screen.getByRole('button', {name: 'Options for column day'}).elements();
  const accent = getComputedStyle(screen.getByRole('link', {name: 'Accent'}).element()).color;
  const readColor = (element: Element | undefined): string => getComputedStyle(element!).color;

  expect(readColor(atRest)).not.toBe(accent);
  expect(readColor(set)).toBe(accent);
  await userEvent.click(atRest!);
  await expect.poll(() => readColor(atRest)).toBe(accent);
});

/*
 * Helpers.
 */

function Options({isSet}: {isSet: boolean}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <DisclosureButton
        label="Options for column day"
        isExpanded={isOpen}
        controls={PANEL_ID}
        isSet={isSet}
        onPress={() => setIsOpen(current => !current)}
      />
      {isOpen && (
        <div id={PANEL_ID} role="group" aria-label="Column day">
          Contains
        </div>
      )}
    </>
  );
}
