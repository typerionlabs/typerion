import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {robotGlyph} from '#/deferredGlyphs.tsx';
import {DisclosureRow} from '#/DisclosureRow.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const COLUMN_WIDTH_PX = 288;

/*
 * Tests.
 */

test('a narrow disclosure keeps its label and chevron inside a finger-sized row', async () => {
  const screen = await render(
    <div style={{width: COLUMN_WIDTH_PX, marginInline: 16}}>
      <DisclosureRow label="Claude Code" glyph={robotGlyph} isExpanded={false} controls={undefined} />
    </div>
  );
  const row = screen.getByRole('button', {name: 'Claude Code'}).element();
  const before = row.getBoundingClientRect().toJSON();
  expect(before.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  const icons = row.querySelectorAll('svg');
  expect(icons[1]!.getBoundingClientRect().right).toBeLessThanOrEqual(before.right);
  await tapFinger(row);
  expect(row.getBoundingClientRect().toJSON()).toEqual(before);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
