import '#/index.css';
import {test} from 'vitest';

import {expectSteadyButton, expectSteadyField, STEADY_CASES} from '#/fileField.fixture.tsx';

/*
 * Tests.
 */

test.each(STEADY_CASES)(
  'a $width field for $count of $accept, by touch, is as tall chosen and after Remove as it was empty',
  async field => {
    await expectSteadyField(field);
  }
);

test.each(['wide', 'narrow'] as const)(
  'a %s field drawn as its button alone, by touch, is as tall once a file is chosen, and offers no Remove',
  async width => {
    await expectSteadyButton(width);
  }
);
