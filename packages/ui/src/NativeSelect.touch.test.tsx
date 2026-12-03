import '#/index.css';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {VersionSelect} from '#/NativeSelect.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

const TOUCH_TARGET_PX = 44;

test('a version press requests its list without opening an unready picker or moving its value', async () => {
  const onIntent = vi.fn();
  const props = {
    label: 'Version of three',
    value: '1.0.0',
    options: [{value: '1.0.0', label: '1.0.0'}],
    onChange: vi.fn(),
    onIntent,
    isReady: false,
    isPending: false,
    descriptionId: 'description'
  };
  const screen = await render(
    <>
      <VersionSelect {...props} />
      <p id="description">Used in scene</p>
    </>
  );
  const select = screen.getByRole('combobox', {name: 'Version of three'});
  const before = select.element().getBoundingClientRect().toJSON();
  expect(before.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapFinger(select.element());
  expect(onIntent).toHaveBeenCalledExactlyOnceWith('press');
  await screen.rerender(
    <>
      <VersionSelect {...props} isPending />
      <p id="description">Used in scene</p>
    </>
  );
  await expect.element(select).toHaveAttribute('aria-busy', 'true');
  expect(select.element().getBoundingClientRect().toJSON()).toEqual(before);
  await screen.rerender(
    <>
      <VersionSelect {...props} isReady />
      <p id="description">Used in scene</p>
    </>
  );
  await expect.element(select).not.toHaveAttribute('aria-busy');
  expect(select.element().getBoundingClientRect().toJSON()).toEqual(before);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
