import {useId, useState} from 'react';
import {expect, onTestFinished} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import type {ChosenFile} from '#/fileChoice.ts';
import {FileField} from '#/FileField.tsx';

/*
 * Types.
 */

export type Width = 'wide' | 'narrow';

export type SteadyCase = {
  readonly width: Width;
  readonly accept: readonly string[];
  readonly count: 'one' | 'several';
  readonly file: string;
};

/*
 * Constants.
 */

/** How far a field's height may move between its states before a reader would see it. */
const STEADY_HEIGHT_PX = 0.5;

/** Narrower than the design system's narrow breakpoint, where the actions take a line of their own. */
const NARROW_WIDTH_PX = 320;

const WIDE_WIDTH_PX = 1024;

const PAGE_HEIGHT_PX = 720;

/** Each width, for a field that takes one table and for one that takes several photos. */
export const STEADY_CASES: readonly SteadyCase[] = (['wide', 'narrow'] as const).flatMap(width => [
  {width, accept: ['.csv', '.tsv'], count: 'one' as const, file: 'launches.csv'},
  {width, accept: ['image/*'], count: 'several' as const, file: 'photo.png'}
]);

/*
 * Helpers.
 */

/**
 * Expects a field at `width` to keep its height once `file` is chosen and after Remove.
 * @sideEffect Sets the page's width until the test ends, and chooses and removes a file.
 */
export async function expectSteadyField({width, accept, count, file}: SteadyCase): Promise<void> {
  await sizePage(width);
  const screen = await render(<ChoosingField accept={accept} count={count} />);
  const zone = screen.container.querySelector('[data-state]');
  if (zone === null) {
    throw new Error('The field drew no zone.');
  }
  const empty = zone.getBoundingClientRect().height;

  await userEvent.upload(screen.getByLabelText('upload'), new File(['a'], file));
  await expect.element(screen.getByText(file)).toBeVisible();
  const chosen = zone.getBoundingClientRect().height;
  await userEvent.click(screen.getByRole('button', {name: 'Remove'}));
  await expect.poll(() => zone.getAttribute('data-state')).toBe('empty');
  const removed = zone.getBoundingClientRect().height;

  expect(Math.abs(chosen - empty)).toBeLessThanOrEqual(STEADY_HEIGHT_PX);
  expect(Math.abs(removed - empty)).toBeLessThanOrEqual(STEADY_HEIGHT_PX);
}

/**
 * Expects a field drawn as its button alone at `width` to keep its height once a file is chosen.
 * @sideEffect Sets the page's width until the test ends, and chooses a file.
 */
export async function expectSteadyButton(width: Width): Promise<void> {
  await sizePage(width);
  const screen = await render(<ChoosingButton />);
  const button = screen.getByText('Open…').element();
  const empty = button.getBoundingClientRect().height;

  await userEvent.upload(screen.getByLabelText('Open…'), new File(['a'], 'launches.csv'));
  await expect.element(screen.getByText('1 chosen')).toBeInTheDocument();

  expect(Math.abs(button.getBoundingClientRect().height - empty)).toBeLessThanOrEqual(STEADY_HEIGHT_PX);
  expect(screen.container.querySelector('button')).toBeNull();
}

/** @sideEffect Sets the page's width until the test ends. */
async function sizePage(width: Width): Promise<void> {
  const {innerWidth, innerHeight} = window;
  await page.viewport(width === 'wide' ? WIDE_WIDTH_PX : NARROW_WIDTH_PX, PAGE_HEIGHT_PX);
  onTestFinished(async () => {
    await page.viewport(innerWidth, innerHeight);
  });
}

function ChoosingButton() {
  const [value, setValue] = useState<readonly ChosenFile[]>([]);
  return (
    <>
      <FileField
        presentation="button"
        label="Open…"
        accept={['.csv']}
        count="one"
        value={value}
        onChange={setValue}
      />
      <output>{value.length} chosen</output>
    </>
  );
}

function ChoosingField({accept, count}: {accept: readonly string[]; count: 'one' | 'several'}) {
  const labelId = useId();
  const [value, setValue] = useState<readonly ChosenFile[]>([]);
  return (
    <>
      <span id={labelId}>upload</span>
      <FileField labelId={labelId} accept={accept} count={count} value={value} onChange={setValue} />
    </>
  );
}
