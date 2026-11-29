import '#/index.css';
import {test} from 'vitest';

import {expectSteadyField, STEADY_CASES} from '#/fileField.fixture.tsx';

/*
 * Tests.
 */

test.each(STEADY_CASES)(
  'a $width field for $count of $accept, by touch, is as tall chosen and after Remove as it was empty',
  async field => {
    await expectSteadyField(field);
  }
);
