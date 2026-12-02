import '#/index.css';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {previewGlyph} from '#/deferredGlyphs.tsx';
import {editGlyph} from '#/glyphs.tsx';
import {IconSegmentedControl} from '#/IconSegmentedControl.tsx';
import {readKeyboardPlatform} from '#/keyboardPlatform.ts';

/*
 * Constants.
 */

const MODES = [
  {id: 'edit', label: 'Edit', icon: editGlyph},
  {id: 'preview', label: 'Preview', icon: previewGlyph}
] as const;

/** `Mod+E` as this computer writes it. */
const MODE_SHORTCUT_TEXT = readKeyboardPlatform() === 'mac' ? '⌘E' : 'Ctrl+E';

/*
 * Tests.
 */

test('Tab through the icon toolbar leaves the mode unchanged in both directions', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <>
      <Button>Before</Button>
      <IconSegmentedControl label="Mode" options={MODES} selected="edit" onChange={onChange} />
      <Button>After</Button>
    </>
  );
  await userEvent.keyboard('{Tab}{Tab}');
  await expect.element(screen.getByRole('radio', {name: 'Edit'})).toHaveFocus();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'After'})).toHaveFocus();
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(screen.getByRole('radio', {name: 'Edit'})).toHaveFocus();
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(screen.getByRole('button', {name: 'Before'})).toHaveFocus();
  expect(onChange).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('radio', {name: 'Edit'})).toBeChecked();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('a temporary wait keeps keyboard focus without allowing a choice, then resumes from there', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <IconSegmentedControl label="Mode" options={MODES} selected="edit" onChange={onChange} />
  );
  await userEvent.keyboard('{Tab}{ArrowRight}');
  const preview = screen.getByRole('radio', {name: 'Preview'});
  await expect.element(preview).toHaveFocus();
  await screen.rerender(
    <IconSegmentedControl label="Mode" options={MODES} selected="edit" onChange={onChange} isDisabled />
  );
  await expect.element(preview).toHaveFocus();
  await userEvent.keyboard(' ');
  expect(onChange).not.toHaveBeenCalled();
  await screen.rerender(
    <IconSegmentedControl label="Mode" options={MODES} selected="edit" onChange={onChange} />
  );
  await expect.element(preview).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(onChange).toHaveBeenCalledWith('preview');
});

test('options shown as icons are squares, each named, and a hover shows the name and the shortcut', async () => {
  const screen = await render(
    <IconSegmentedControl
      label="Mode"
      shortcut="Mod+E"
      options={MODES}
      selected="edit"
      onChange={() => undefined}
    />
  );
  for (const {label} of MODES) {
    const option = screen.getByRole('radio', {name: label});
    const box = option.element().getBoundingClientRect();
    expect(box.width).toBe(box.height);
    await userEvent.hover(document.body);
    await userEvent.hover(option.element());
    await expect
      .element(screen.getByRole('tooltip', {includeHidden: true}))
      .toHaveTextContent(`${label}${MODE_SHORTCUT_TEXT}`);
    await expect.element(option).not.toHaveAttribute('aria-describedby');
  }
  await expect
    .element(screen.getByRole('radiogroup', {name: 'Mode'}))
    .toHaveAttribute('aria-keyshortcuts', readKeyboardPlatform() === 'mac' ? 'Meta+E' : 'Control+E');
});

test('both mode icons keep their names and tooltips on keyboard focus without selecting', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <IconSegmentedControl label="Mode" options={MODES} selected="edit" onChange={onChange} />
  );
  await userEvent.keyboard('{Tab}');
  for (const {label} of MODES) {
    await expect.element(screen.getByRole('radio', {name: label})).toHaveFocus();
    await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent(label);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await userEvent.keyboard('{ArrowRight}');
  }
  expect(onChange).not.toHaveBeenCalled();
});
