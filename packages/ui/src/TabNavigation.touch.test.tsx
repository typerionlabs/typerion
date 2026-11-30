import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {tapFinger} from '#/pointer.fixture.ts';
import {TabNavigation} from '#/TabNavigation.tsx';

const TOUCH_TARGET_PX = 44;

test('page links fit a phone with separate finger targets and no sticky hover', async () => {
  const screen = await render(
    <div style={{width: 320}}>
      <TabNavigation
        label="Notebook workflow"
        currentHref="/files"
        links={[
          {href: '/files', label: 'Write a file'},
          {href: '/account', label: 'Connect your account'}
        ]}
      />
    </div>
  );
  const links = screen.getByRole('link').elements();
  for (const link of links) {
    const box = link.getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(box.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    link.addEventListener('click', event => event.preventDefault());
    await tapFinger(link);
    expect(link.hasAttribute('data-hovered')).toBe(false);
    expect(getComputedStyle(link).backgroundImage).toBe('none');
  }
  expect(links[0]!.getBoundingClientRect().right).toBeLessThanOrEqual(links[1]!.getBoundingClientRect().left);
  expect(links[1]!.getBoundingClientRect().right).toBeLessThanOrEqual(
    screen.container.firstElementChild!.getBoundingClientRect().right
  );
});
