import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ColorPicker} from '#/ColorPicker.tsx';
import {DatePicker, DateRangePicker} from '#/DatePicker.tsx';
import {MultiSelect} from '#/MultiSelect.tsx';
import type {MultiSelectOption} from '#/multiSelection.ts';
import {NativeSelect} from '#/NativeSelect.tsx';
import {NumberField} from '#/NumberField.tsx';
import {RangeSlider} from '#/RangeSlider.tsx';
import {SearchField} from '#/SearchField.tsx';
import {Slider} from '#/Slider.tsx';
import {TextArea} from '#/TextArea.tsx';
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

/** A source that draws a field of its own, by its tag, its React Aria part or a typed surface. */
const DRAWS_FIELD =
  /<input|<textarea|<select|contentEditable|\b(Input|TextArea|DateInput|DateSegment|SearchField|NumberField|TextField|TextInput|ValueBox)\b/;

/** The sources the page below draws, each a field component or one its components render. */
const RENDERED = [
  'ColorPickerField.tsx',
  'DatePickerField.tsx',
  'MultiSelect.tsx',
  'NativeSelect.tsx',
  'NumberField.tsx',
  'RangeSlider.tsx',
  'SearchField.tsx',
  'Slider.tsx',
  'TextArea.tsx',
  'TextField.tsx',
  'TextInput.tsx',
  'ValueBox.tsx'
];

/** Sources whose fields take no typed text, so a phone never zooms into them. */
const UNTYPED = {
  'ChoicePills.tsx': 'radios and checkboxes',
  'FileField.tsx': 'a file input',
  'FileTrigger.tsx': 'a file input',
  'TabBar.tsx': 'radios'
};

const MOONS: readonly MultiSelectOption[] = Array.from({length: 13}, (_, index) => ({
  value: `moon-${index}`,
  label: `Moon ${index + 1}`
}));

/*
 * Tests.
 */

test('on a touch screen every field ui draws keeps its text at 16px, so a phone never zooms into it', async () => {
  const noop = () => undefined;
  const screen = await render(
    <form>
      <TextField label="Name" value="" onChange={noop} autoComplete="off" />
      <TextField label="Notes" value="" onChange={noop} autoComplete="off" rows={3} />
      <TextInput aria-label="Plain" />
      <TextArea aria-label="Plain lines" />
      <SearchField label="Search orbits" value="" onChange={noop} />
      <NumberField label="Count" value={3} onChange={noop} />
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

test('every source that draws a field is drawn above, or takes no typed text', () => {
  const sources = import.meta.glob<string>(['./**/*.tsx', '!./**/*.{test,stories,fixture}.tsx'], {
    query: '?raw',
    import: 'default',
    eager: true
  });
  const unchecked = Object.entries(sources)
    .filter(([, source]) => DRAWS_FIELD.test(source))
    .map(([path]) => path.replace(/^\.\//, ''))
    .filter(path => !RENDERED.includes(path) && !(path in UNTYPED))
    .map(path => `${path}: draw it in the touch test above and add it to RENDERED, or to UNTYPED with why`);

  expect(unchecked).toEqual([]);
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
