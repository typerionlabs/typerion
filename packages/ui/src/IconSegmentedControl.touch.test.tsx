import '#/index.css';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {previewGlyph} from '#/deferredGlyphs.tsx';
import {editGlyph} from '#/glyphs.tsx';
import {IconSegmentedControl} from '#/IconSegmentedControl.tsx';
import {tapFinger} from '#/pointer.fixture.ts';
import {TOOLTIP_DELAY_MS} from '#/tooltipLoad.ts';

/*
 * Constants.
 */

const MODES = [
  {id: 'edit', label: 'Edit', icon: editGlyph},
  {id: 'preview', label: 'Preview', icon: previewGlyph}
] as const;

const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('under a finger, an option shown as its icon alone reaches a full target both ways', async () => {
  const screen = await render(
    <IconSegmentedControl label="Mode" options={MODES} selected="edit" onChange={() => undefined} />
  );

  const face = screen.getByRole('radio', {name: 'Preview'}).element();
  const reach = getComputedStyle(face, '::after');

  expect(Number.parseFloat(reach.width)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(Number.parseFloat(reach.height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
});

test('tapping either mode icon selects it without leaving a tooltip on screen', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(<ModeChoice />);
  for (const {label} of MODES.toReversed()) {
    const option = screen.getByRole('radio', {name: label});
    await tapFinger(option.element());
    await expect.element(option).toBeChecked();
    await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS * 2);
    expect(screen.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
  }
});

/*
 * Helpers.
 */

function ModeChoice() {
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  return <IconSegmentedControl label="Mode" options={MODES} selected={mode} onChange={setMode} />;
}
