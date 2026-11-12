import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Checkbox} from '#/Checkbox.tsx';
import {Link} from '#/Link.tsx';
import {pressMouse, readTouchReach, releaseMouse} from '#/pointer.fixture.ts';
import {Radio, RadioGroup} from '#/RadioGroup.tsx';

/*
 * Constants.
 */

/** The drawn box, `checkbox.box`, which a finger's reach leaves as it is. */
const BOX_PX = 18;

const TOUCH_TARGET_PX = 44;
const HIT_EDGE_INSET_PX = 1;

/*
 * Tests.
 */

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
    const reach = readTouchReach(label);
    expect(reach.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(reach.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    // Drawn out of flow, so the reach moves nothing around the choice.
    expect(getComputedStyle(label, '::after').position).toBe('absolute');
    const after = glyph.getBoundingClientRect();
    expect({width: after.width, height: after.height}).toEqual({width: BOX_PX, height: BOX_PX});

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
