import type {Locator, Page} from '@playwright/test';

import {choosePreview, gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Box = {
  readonly name: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

type ControlLayout = {
  readonly name: string;
  readonly boxes: readonly Box[];
  readonly overlaps: readonly {readonly first: Box; readonly second: Box}[];
  readonly reset: Box | undefined;
  readonly isResetOnNameRow: boolean;
  readonly isResetAboveField: boolean;
  readonly listRight: number;
};

/*
 * Constants.
 */

const NARROW_WIDTH = 320;
const ROOMY_WIDTH = 390;
const CLIPPED_WIDTH = 280;
const VIEWPORT_HEIGHT = 900;
const WIDTHS = [NARROW_WIDTH, ROOMY_WIDTH] as const;

/** Rounding a browser leaves between boxes that touch. */
const SLACK_PX = 0.5;

/** Excludes clipped accessibility inputs and the zero-height menu sizers. */
const MIN_VISIBLE_BOX_PX = 2;

/** A cold sandbox settles before the cell's controls render. */
const CONTROLS_MS = 30_000;

const FIELD_CELLS = ['gauge', 'entry'] as const;
const FIELD_NAMES = ['Speed', 'Span', 'Count', 'Name', 'Notes', 'Day', 'Days', 'When', 'Shade'] as const;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const STARS = ['Sun', 'Sirius', 'Vega', 'Pollux', 'Altair', 'Rigel', 'TRAPPIST-1'];
const LONG_OPTION = 'A very long option label that runs to about sixty characters';
const MIXED_OPTION = '🌧️ 雨の日 Rainy day ☔';
const LONG_OPTIONS = ['Monday', 'Tuesday', 'Thursday', 'Friday', 'Saturday', LONG_OPTION, MIXED_OPTION];

const NOTEBOOK = `---
typerion: 1
title: Control layout
summary: ''
---

\`\`\`ts {#gauge}
import {slider} from 'typerion:input';

export const speed = slider({label: 'Speed', min: 0, max: 30, value: 12, step: 0.5, unit: 'm/s'});
export const span = slider({label: 'Span', min: 0, max: 100, value: [20, 60], step: 1});
\`\`\`

\`\`\`ts {#entry}
import {color, date, datetime, number, text} from 'typerion:input';

export const count = number({label: 'Count', value: 3, min: 0, max: 10, step: 1});
export const name = text({label: 'Name', value: 'milo'});
export const notes = text({label: 'Notes', value: 'A short note', lines: 3});
export const day = date({label: 'Day', value: '2026-03-13'});
export const days = date({label: 'Days', value: ['2026-03-01', '2026-03-13']});
export const when = datetime({label: 'When', value: '2026-03-13T09:00', timeZone: 'Europe/London'});
export const shade = color({label: 'Shade', value: '#4682b4'});
\`\`\`

\`\`\`ts {#choices}
import {choice} from 'typerion:input';

export const today = choice({label: 'Today', options: ${JSON.stringify(WEEKDAYS)}, value: 'Wednesday'});
export const star = choice({label: 'Star', options: ${JSON.stringify(STARS)}, value: 'TRAPPIST-1'});
export const long = choice({label: 'Long', options: ${JSON.stringify(LONG_OPTIONS)}, value: ${JSON.stringify(LONG_OPTION)}});
export const mixed = choice({label: 'Mixed', options: ${JSON.stringify(LONG_OPTIONS)}, value: ${JSON.stringify(MIXED_OPTION)}});
\`\`\`
`;

/*
 * Tests.
 */

for (const width of WIDTHS) {
  test(`at ${width}px, control parts stay apart and resets end their control's name row`, async ({
    page
  }, testInfo) => {
    await openControls(page, width);
    const layouts = (
      await Promise.all(
        FIELD_CELLS.map(cell =>
          page
            .getByRole('list', {name: `Controls of cell ${cell}`, exact: true})
            .evaluate(readLayouts, {slack: SLACK_PX, minBox: MIN_VISIBLE_BOX_PX})
        )
      )
    ).flat();

    expect(layouts.map(layout => layout.name)).toEqual(FIELD_NAMES);
    for (const layout of layouts) {
      expect(layout.overlaps, `${layout.name}: visible sibling parts overlap`).toEqual([]);
      for (const box of layout.boxes) {
        expect(box.right, `${layout.name}: ${box.name} runs past its cell`).toBeLessThanOrEqual(
          layout.listRight + SLACK_PX
        );
      }
      if (layout.reset !== undefined) {
        expect(layout.isResetOnNameRow, `${layout.name}: reset left its name's row`).toBe(true);
        expect(layout.isResetAboveField, `${layout.name}: reset is not above its field`).toBe(true);
      }
    }
    const resetRights = layouts.flatMap(layout =>
      layout.reset === undefined ? [] : [Math.round(layout.reset.right)]
    );
    expect(new Set(resetRights).size, 'all resets end at one right edge').toBe(1);
    if (width === NARROW_WIDTH) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({fullPage: true, path: testInfo.outputPath('controls-320.png')});
    }
  });
}

test('at 390px, native menus show the longest weekday and star clear of their chevrons', async ({page}) => {
  await openControls(page, ROOMY_WIDTH);
  for (const [name, value] of [
    ['Today', 'Wednesday'],
    ['Star', 'TRAPPIST-1']
  ] as const) {
    const menu = page.getByRole('combobox', {name, exact: true});
    await menu.scrollIntoViewIfNeeded();
    await expect(menu).toHaveValue(value);
    const shown = await readShownValue(menu);
    expect(shown.text).toBe(value);
    expect(shown.isCut, `${name}: its longest value is cut`).toBe(false);
    expect(shown.textLeft).toBeGreaterThanOrEqual(shown.fieldLeft - SLACK_PX);
    expect(shown.textRight, `${name}: its text meets the chevron`).toBeLessThanOrEqual(
      shown.chevronLeft + SLACK_PX
    );
  }
});

test('at 280px, long and mixed-width choices fit their cell and truncate before the chevron', async ({
  page
}, testInfo) => {
  await openControls(page, CLIPPED_WIDTH);
  for (const name of ['Long', 'Mixed']) {
    const menu = page.getByRole('combobox', {name, exact: true});
    await menu.scrollIntoViewIfNeeded();
    const shown = await readShownValue(menu);
    expect(shown.fieldRight, `${name}: menu runs past its cell`).toBeLessThanOrEqual(
      shown.cellRight + SLACK_PX
    );
    expect(shown.textLeft, `${name}: its first letter is clipped`).toBeGreaterThanOrEqual(
      shown.fieldLeft - SLACK_PX
    );
    expect(shown.contentRight, `${name}: text runs under its chevron`).toBeLessThanOrEqual(
      shown.chevronLeft + SLACK_PX
    );
    if (name === 'Long') {
      expect(shown.isCut, 'the long value should reach the clipping boundary').toBe(true);
    }
    if (shown.isCut) {
      expect(shown.overflow, `${name}: a cut value has no ellipsis`).toBe('ellipsis');
    }
  }
  await page.getByRole('list', {name: 'Controls of cell choices', exact: true}).screenshot({
    path: testInfo.outputPath('menus-280.png')
  });
});

/*
 * Helpers.
 */

/** @sideEffect Opens a real notebook and wakes its visible date and color fields. */
async function openControls(page: Page, width: number): Promise<void> {
  await page.setViewportSize({width, height: VIEWPORT_HEIGHT});
  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('main').getByText('Open…', {exact: true}).click();
  await (
    await choosing
  ).setFiles({
    name: 'controls.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK)
  });
  await expect(page).toHaveURL(/\/drafts\/[a-z2-7]+\/edit$/);
  await expect(page.getByRole('slider', {name: 'Speed', exact: true})).toBeVisible({timeout: CONTROLS_MS});
  await choosePreview(page);
  await expect(page.getByRole('button', {name: /^Run cell gauge(?:, loading)?$/})).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('slider', {name: 'Speed', exact: true})).toBeVisible({timeout: CONTROLS_MS});
  for (const name of ['Day', 'Days', 'When', 'Shade']) {
    const field = page.getByRole('group', {name, exact: true});
    await page.getByText(name, {exact: true}).scrollIntoViewIfNeeded();
    const role = name === 'Shade' ? 'textbox' : 'spinbutton';
    await expect(field.getByRole(role).first()).toBeVisible({timeout: CONTROLS_MS});
  }
  await expect(page.getByRole('combobox', {name: 'Mixed', exact: true})).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * Nested groups contain their own fields. Only siblings collide, except the range's shared track.
 * @sideEffect Reads live DOM geometry.
 */
function readLayouts(
  list: Element,
  {slack, minBox}: {slack: number; minBox: number}
): readonly ControlLayout[] {
  return [...list.children].map(row => {
    const label = row.querySelector<HTMLElement>('label, legend, [class*="__name"]');
    if (label === null) {
      throw new Error('A rendered control has no label.');
    }
    const parts = [
      ...row.querySelectorAll<HTMLElement>(
        'label, legend, [class*="__name"], [role="group"], [role="spinbutton"], textarea, input, select, button'
      )
    ]
      .map(element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          element,
          isVisible:
            rect.width > minBox &&
            rect.height > minBox &&
            style.opacity !== '0' &&
            style.visibility !== 'hidden' &&
            style.clipPath === 'none',
          box: {
            name: element.getAttribute('aria-label') ?? element.tagName.toLowerCase(),
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom
          }
        };
      })
      .filter(part => part.isVisible);
    const overlaps = parts.flatMap((first, index) =>
      parts
        .filter((second, secondIndex) => {
          if (
            secondIndex <= index ||
            first.element.contains(second.element) ||
            second.element.contains(first.element)
          ) {
            return false;
          }
          const isSharedTrack =
            [first, second].every(part => part.element.matches('input[type="range"]')) &&
            (['left', 'right', 'top', 'bottom'] as const).every(edge => first.box[edge] === second.box[edge]);
          return (
            !isSharedTrack &&
            first.box.left < second.box.right - slack &&
            first.box.right > second.box.left + slack &&
            first.box.top < second.box.bottom - slack &&
            first.box.bottom > second.box.top + slack
          );
        })
        .map(second => ({first: first.box, second: second.box}))
    );
    const reset = parts.find(part => part.element.matches('button[aria-label^="Reset "]'));
    // A typed value shares the name's row with the reset. Every other field sits below it. A form's
    // hidden input sits out of sight, outside the row.
    const rowBox = row.getBoundingClientRect();
    const fields = parts.filter(
      part =>
        part.box.top >= rowBox.top - slack &&
        part.element !== reset?.element &&
        !part.element.contains(reset?.element ?? null) &&
        !part.element.matches('[aria-label$=", typed"]') &&
        part.element.matches('input, textarea, select, [role="group"], [role="spinbutton"]')
    );
    const nameBox = label.getBoundingClientRect();
    return {
      name: label.textContent!.trim(),
      boxes: parts.map(part => part.box),
      overlaps,
      reset: reset?.box,
      isResetOnNameRow:
        reset !== undefined && nameBox.top < reset.box.bottom && nameBox.bottom > reset.box.top,
      isResetAboveField:
        reset !== undefined && fields.every(part => part.box.top >= reset.box.bottom - slack),
      listRight: list.getBoundingClientRect().right
    };
  });
}

/** @sideEffect Reads the real shown text, clipping box and transformed chevron. */
async function readShownValue(menu: Locator) {
  return menu.evaluate(select => {
    const holder = select.parentElement;
    const shown = select.nextElementSibling;
    const cell = select.closest('article, section');
    if (holder === null || !(shown instanceof HTMLElement) || cell === null) {
      throw new Error('The native menu has no shown value, holder or cell.');
    }
    const fieldBox = select.getBoundingClientRect();
    const shownBox = shown.getBoundingClientRect();
    const style = getComputedStyle(shown);
    const glyph = getComputedStyle(holder, '::after');
    let glyphWidth = Number.parseFloat(glyph.width);
    let glyphHeight = Number.parseFloat(glyph.height);
    if (glyph.boxSizing === 'content-box') {
      glyphWidth +=
        Number.parseFloat(glyph.paddingLeft) +
        Number.parseFloat(glyph.paddingRight) +
        Number.parseFloat(glyph.borderLeftWidth) +
        Number.parseFloat(glyph.borderRightWidth);
      glyphHeight +=
        Number.parseFloat(glyph.paddingTop) +
        Number.parseFloat(glyph.paddingBottom) +
        Number.parseFloat(glyph.borderTopWidth) +
        Number.parseFloat(glyph.borderBottomWidth);
    }
    const origin = glyph.transformOrigin.split(' ');
    const originX = Number.parseFloat(origin[0]!);
    const originY = Number.parseFloat(origin[1]!);
    const transform = new DOMMatrixReadOnly(glyph.transform);
    const corners = [
      [0, 0],
      [glyphWidth, 0],
      [0, glyphHeight],
      [glyphWidth, glyphHeight]
    ] as const;
    const glyphLeft =
      holder.getBoundingClientRect().right -
      Number.parseFloat(glyph.right) -
      glyphWidth +
      Math.min(
        ...corners.map(
          ([x, y]) => new DOMPoint(x - originX, y - originY).matrixTransform(transform).x + originX
        )
      );
    if (!Number.isFinite(glyphLeft)) {
      throw new Error('The native menu chevron has no rendered geometry.');
    }
    const range = document.createRange();
    range.selectNodeContents(shown);
    const text = range.getBoundingClientRect();
    return {
      text: shown.textContent,
      textLeft: text.left,
      textRight: text.right,
      contentRight:
        shownBox.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth),
      fieldLeft: fieldBox.left,
      fieldRight: fieldBox.right,
      cellRight: cell.getBoundingClientRect().right,
      chevronLeft: glyphLeft,
      isCut: shown.scrollWidth > shown.clientWidth,
      overflow: style.textOverflow
    };
  });
}
