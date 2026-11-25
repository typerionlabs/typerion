import '#/index.css';
import {useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {SectionNavigation} from '#/SectionNavigation.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('touch section rows and Back stay reachable and open only the chosen section', async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(1280, 900));
  const screen = await render(<Sections />);
  const tab = screen.getByRole('tab', {name: 'Files'});
  expect(tab.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await userEvent.click(tab);
  await expect.element(screen.getByRole('tabpanel', {name: 'Files'})).toBeVisible();
  const back = screen.getByRole('button', {name: 'All sections'});
  expect(back.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await userEvent.click(back);
  await expect.element(tab).toHaveFocus();
});

/*
 * Helpers.
 */

function Sections() {
  const [selected, setSelected] = useState<string | undefined>(undefined);
  return (
    <SectionNavigation
      label="Sections"
      selected={selected}
      onChange={setSelected}
      sections={[
        {id: 'general', label: 'General', children: <p>Appearance choices</p>},
        {id: 'files', label: 'Files', children: <p>File storage choices</p>}
      ]}
    />
  );
}
