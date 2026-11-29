import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ColorPicker} from '#/ColorPicker.tsx';
import {DatePicker, DateRangePicker} from '#/DatePicker.tsx';
import {ExactNumberField} from '#/ExactNumberField.tsx';
import {MultiSelect} from '#/MultiSelect.tsx';
import type {MultiSelectOption} from '#/multiSelection.ts';
import {NativeSelect} from '#/NativeSelect.tsx';
import {NumberField} from '#/NumberField.tsx';
import {RangeSlider} from '#/RangeSlider.tsx';
import {SearchField} from '#/SearchField.tsx';
import {Slider} from '#/Slider.tsx';
import {TextArea} from '#/TextArea.tsx';
import {TextAreaField} from '#/TextAreaField.tsx';
import {TextField} from '#/TextField.tsx';
import {TextInput} from '#/TextInput.tsx';

/*
 * Constants.
 */

/** Below this, Safari on a phone zooms the page into a field it focuses. */
const FIELD_FONT_PX = 16;

/** Every field a person types into: not a box, a choice, a slider's track or a file picker. */
const TYPED_FIELDS =
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="hidden"]), textarea, select, [contenteditable="true"]';

const MOONS: readonly MultiSelectOption[] = Array.from({length: 13}, (_, index) => ({
  value: `moon-${index}`,
  label: `Moon ${index + 1}`
}));

/*
 * Tests.
 */

test('on a touch screen typed fields keep text at 16px, so a phone never zooms into them', async () => {
  const noop = () => undefined;
  const screen = await render(
    <form>
      <TextField label="Name" value="" onChange={noop} autoComplete="off" />
      <TextAreaField label="Notes" value="" onChange={noop} autoComplete="off" rows={3} />
      <TextInput aria-label="Plain" />
      <TextArea aria-label="Plain lines" />
      <SearchField label="Search orbits" value="" onChange={noop} />
      <NumberField label="Count" value={3} onChange={noop} />
      <ExactNumberField label="Required count" value={3} onChange={noop} />
      <NativeSelect label="Planet" value="mars" onChange={noop} options={[{value: 'mars', label: 'Mars'}]} />
      <DatePicker label="Launch" value="2026-10-26" defaultValue="2026-10-26" onChange={noop} />
      <DateRangePicker
        label="Week"
        value={['2026-10-12', '2026-10-18']}
        defaultValue={['2026-10-12', '2026-10-18']}
        onChange={noop}
      />
      <ColorPicker label="Line" value="#1f77b4" defaultValue="#1f77b4" onChange={noop} />
      <Slider label="Speed" value={4} defaultValue={4} onChange={noop} min={0} max={10} step={1} />
      <RangeSlider
        label="Years"
        value={[2, 6]}
        defaultValue={[2, 6]}
        onChange={noop}
        min={0}
        max={10}
        step={1}
      />
      <MultiSelect label="Moons" options={MOONS} selected="all" onChange={noop} />
    </form>
  );
  await expect.element(screen.getByRole('spinbutton').first()).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', {name: 'Moons: All'}));
  await expect.element(screen.getByRole('searchbox', {name: /Moons/})).toBeVisible();

  expect(matchMedia('(pointer: coarse)').matches).toBe(true);
  expect(readSmallFields()).toEqual([]);
});

/*
 * Helpers.
 */

/** Each drawn field under 16px, as its name and size. */
function readSmallFields(): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>(TYPED_FIELDS)]
    .filter(field => field.getClientRects().length > 0)
    .filter(field => Number.parseFloat(getComputedStyle(field).fontSize) < FIELD_FONT_PX)
    .map(field => `${field.getAttribute('aria-label') ?? field.tagName} ${getComputedStyle(field).fontSize}`);
}
