import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Link} from '#/Link.tsx';

/*
 * Constants.
 */

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

const LONG_LABEL = 'Every case this notebook was reported in, oldest first, with what was decided';

/** Narrower than `LONG_LABEL` on one line, so it wraps. */
const NARROW_COLUMN_PX = 160;

/*
 * Tests.
 */

test("on a touch screen a short standalone link is a finger's reach both ways", async () => {
  const screen = await render(
    <Link href="/cases/1" placement="standalone">
      Case
    </Link>
  );
  const box = screen.getByRole('link').element().getBoundingClientRect();

  expect(box.height).toBe(TOUCH_TARGET_PX);
  expect(box.width).toBe(TOUCH_TARGET_PX);
});

test('on a touch screen a long standalone label wraps inside its box, which grows taller', async () => {
  const screen = await render(
    <div style={{width: NARROW_COLUMN_PX}}>
      <Link href="/cases" placement="standalone">
        {LONG_LABEL}
      </Link>
    </div>
  );
  const link = screen.getByRole('link').element();
  const box = link.getBoundingClientRect();

  // One box around every line, rather than a box per line as running text has.
  expect(link.getClientRects()).toHaveLength(1);
  expect(box.width).toBeLessThanOrEqual(NARROW_COLUMN_PX);
  expect(box.height).toBeGreaterThan(TOUCH_TARGET_PX);
});

test('on a touch screen an inline link in a sentence keeps its line', async () => {
  const screen = await render(
    <p>
      Read the <Link href="/guide">guide</Link> first.
    </p>
  );
  const link = screen.getByRole('link').element();

  expect(getComputedStyle(link).display).toBe('inline');
  expect(link.getBoundingClientRect().height).toBeLessThan(TOUCH_TARGET_PX);
});
