import '#/index.css';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {resetGlyph} from '#/glyphs.tsx';
import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
import {NavigationProgress, PendingLabel} from '#/Spinner.tsx';
import type {PendingLabelProps} from '#/Spinner.tsx';

/*
 * Constants.
 */

const PHONE_VIEWPORT = {width: 320, height: 800};

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

for (const mode of READER_MODES) {
  test(`text statuses stay flush with their neighbors through indicator swaps in ${mode}`, async () => {
    await emulateReaderMode(mode);
    await page.viewport(PHONE_VIEWPORT.width, PHONE_VIEWPORT.height);
    const draw = (status: PendingLabelProps['status']) => (
      <p>
        <span>Reference edge</span>
        <br />
        <span role="status">
          <PendingLabel status={status}>
            <span>Human check complete.</span>
          </PendingLabel>
        </span>
        <span>Next action</span>
      </p>
    );
    const screen = await render(draw('pending'));
    await document.fonts.ready;
    const status = screen.getByRole('status').element();
    const neighbor = screen.getByText('Next action').element();
    const text = screen.getByText('Human check complete.').element();
    const reference = screen.getByText('Reference edge').element();
    expect(readBox(text).x).toBe(readBox(reference).x);
    const indicator = status.querySelector('[aria-hidden="true"]')!;
    const pendingGlyph = indicator.querySelector('svg')!;
    expect(indicator.getBoundingClientRect().left).toBeGreaterThanOrEqual(text.getBoundingClientRect().right);
    const before = [status, neighbor, text, indicator, pendingGlyph].map(readBox);
    const pendingDrawing = pendingGlyph.innerHTML;

    await screen.rerender(draw('complete'));
    const completeGlyph = indicator.querySelector('svg')!;
    expect(completeGlyph).not.toBeNull();
    expect(completeGlyph.innerHTML).not.toBe(pendingDrawing);
    expect([status, neighbor, text, indicator, completeGlyph].map(readBox)).toEqual(before);
    expect(getComputedStyle(completeGlyph).animationName).toBe('none');
    expect(getComputedStyle(completeGlyph).color).toBe(getComputedStyle(text).color);
    expect(completeGlyph.getAttribute('aria-hidden')).toBe('true');
    await expect.element(screen.getByRole('img')).not.toBeInTheDocument();
    await expect.element(screen.getByRole('status')).toHaveTextContent('Human check complete.');

    await screen.rerender(draw('settled'));
    expect(indicator.querySelector('svg')).toBeNull();
    expect([status, neighbor, text, indicator].map(readBox)).toEqual(before.slice(0, -1));
  });

  test(`navigation progress starts at its padded content edge in ${mode}`, async () => {
    await emulateReaderMode(mode);
    const screen = await render(<NavigationProgress />);
    await expect.element(screen.getByText('Loading…', {exact: true})).toBeVisible();
    await document.fonts.ready;
    const status = screen.getByRole('status').element();
    const label = screen.getByText('Loading…', {exact: true}).element();
    const words = [...label.childNodes].find(node => node.nodeType === Node.TEXT_NODE)!;
    const range = document.createRange();
    range.selectNodeContents(words);
    const style = getComputedStyle(status);
    const contentLeft =
      status.getBoundingClientRect().left +
      Number.parseFloat(style.borderLeftWidth) +
      Number.parseFloat(style.paddingLeft);
    expect(range.getBoundingClientRect().left).toBeCloseTo(contentLeft, 1);
  });
}

for (const mode of READER_MODES) {
  test.each(['natural', 'iconless'] as const)(
    `%s button labels stay still and balanced in ${mode}`,
    async kind => {
      await emulateReaderMode(mode);
      const draw = (status: PendingLabelProps['status']) => (
        <Button>
          <PendingLabel status={status} glyph={kind === 'natural' ? resetGlyph : undefined}>
            <span>Restore this version</span>
          </PendingLabel>
        </Button>
      );
      const screen = await render(draw('settled'));
      await document.fonts.ready;
      const button = screen.getByRole('button', {name: 'Restore this version'}).element();
      const text = screen.getByText('Restore this version', {exact: true}).element();
      const before = [button, text].map(readBox);
      if (kind === 'iconless') {
        const face = button.getBoundingClientRect();
        const words = text.getBoundingClientRect();
        expect(words.left - face.left).toBeCloseTo(face.right - words.right, 1);
      } else {
        expect(button.querySelector('svg')!.getBoundingClientRect().right).toBeLessThanOrEqual(
          text.getBoundingClientRect().left
        );
      }
      for (const status of ['pending', 'complete', 'settled'] as const) {
        await screen.rerender(draw(status));
        expect([button, text].map(readBox)).toEqual(before);
        await expect.element(screen.getByRole('button')).toHaveAccessibleName('Restore this version');
      }
    }
  );
}

/*
 * Helpers.
 */

function readBox(element: Element) {
  const {x, y, width, height} = element.getBoundingClientRect();
  return {x, y, width, height};
}
