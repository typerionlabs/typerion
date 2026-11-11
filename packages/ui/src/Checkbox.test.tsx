import '#/index.css';
import {useState} from 'react';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Checkbox} from '#/Checkbox.tsx';
import {Link} from '#/Link.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {emulateTouchScreen, pressMouse, readTouchReach, releaseMouse} from '#/pointer.fixture.ts';
import {Radio, RadioGroup} from '#/RadioGroup.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const HIT_EDGE_INSET_PX = 1;

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

test('in forced colors, a disabled checkbox draws its box apart from an enabled one', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(
    <>
      <Checkbox isSelected onChange={() => undefined}>
        Enabled
      </Checkbox>
      <Checkbox isSelected isDisabled onChange={() => undefined}>
        Disabled
      </Checkbox>
    </>
  );

  const [enabled, disabled] = ['Enabled', 'Disabled'].map(name => readBox(screen.getByText(name).element()));

  expect(disabled?.backgroundColor).not.toBe(enabled?.backgroundColor);
});

test('a box over some picked items reads as mixed, and a press on it picks them all', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <Checkbox isSelected={false} isIndeterminate onChange={onChange}>
      Pick all rows
    </Checkbox>
  );
  const box = screen.getByRole('checkbox', {name: 'Pick all rows'});

  await expect.element(box).toBePartiallyChecked();
  await userEvent.click(screen.getByText('Pick all rows'));

  expect(onChange).toHaveBeenCalledWith(true);
});

test('a hidden label still names the box, and takes no room beside it', async () => {
  const screen = await render(
    <Checkbox isSelected={false} isLabelHidden onChange={() => undefined}>
      Pick Mercury
    </Checkbox>
  );

  await expect.element(screen.getByRole('checkbox', {name: 'Pick Mercury'})).toBeInTheDocument();
  expect(screen.getByText('Pick Mercury').element().getBoundingClientRect().width).toBeLessThanOrEqual(1);
});

test.each(['checkbox', 'radio'] as const)(
  'a hidden %s keeps its drawn size and layout while a coarse pointer reaches outside its glyph',
  async kind => {
    const screen = await render(<HiddenChoice kind={kind} />);
    const input = screen.getByRole(kind, {name: 'Select Mercury'});
    const label = input.element().closest('label');
    const glyph = label?.querySelector('.ty-checkbox__box');
    if (label === null || glyph === null || glyph === undefined) {
      throw new Error('The choice has no label or glyph.');
    }
    const before = glyph.getBoundingClientRect();
    const labelWidth = label.getBoundingClientRect().width;
    await emulateTouchScreen();

    const reach = readTouchReach(label);
    expect(reach.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(reach.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(label.getBoundingClientRect().width).toBe(labelWidth);
    const after = glyph.getBoundingClientRect();
    expect({width: after.width, height: after.height}).toEqual({
      width: before.width,
      height: before.height
    });

    const box = label.getBoundingClientRect();
    const point = {
      x: box.left + box.width / 2 + reach.width / 2 - HIT_EDGE_INSET_PX,
      y: box.top + box.height / 2
    };
    expect(point.x).toBeGreaterThan(after.right);
    await pressMouse(point);
    await releaseMouse(point);
    await expect.element(input).toBeChecked();
  }
);

test('a visible label keeps its link reachable above the coarse press area', async () => {
  await emulateTouchScreen();
  const previousUrl = location.href;
  const screen = await render(
    <Checkbox isSelected={false} onChange={() => undefined}>
      Read the <Link href="#choice-terms">terms</Link>
    </Checkbox>
  );
  try {
    const link = screen.getByRole('link', {name: 'terms'}).element().getBoundingClientRect();
    const point = {x: link.left + link.width / 2, y: link.top + link.height / 2};
    await pressMouse(point);
    await releaseMouse(point);
    await expect.poll(() => location.hash).toBe('#choice-terms');
  } finally {
    history.replaceState(history.state, '', previousUrl);
  }
});

/*
 * Helpers.
 */

function readBox(label: Element): CSSStyleDeclaration {
  const box = label.closest('label')?.querySelector('.ty-checkbox__box');
  if (box === null || box === undefined) {
    throw new Error('The checkbox has no box.');
  }
  return getComputedStyle(box);
}

function HiddenChoice({kind}: {kind: 'checkbox' | 'radio'}) {
  const [selected, setSelected] = useState(false);
  let choice;
  if (kind === 'checkbox') {
    choice = (
      <Checkbox isSelected={selected} isLabelHidden onChange={setSelected}>
        Select Mercury
      </Checkbox>
    );
  } else {
    choice = (
      <Radio value="mercury" isLabelHidden>
        Select Mercury
      </Radio>
    );
  }
  const table = (
    <table>
      <tbody>
        <tr>
          <td>{choice}</td>
          <td>Mercury</td>
        </tr>
      </tbody>
    </table>
  );
  if (kind === 'checkbox') {
    return table;
  }
  return (
    <RadioGroup
      label="Rows"
      value={selected ? 'mercury' : undefined}
      onChange={value => setSelected(value === 'mercury')}
      isLabelHidden
    >
      {table}
    </RadioGroup>
  );
}
