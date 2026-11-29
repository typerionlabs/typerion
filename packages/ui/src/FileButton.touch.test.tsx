import '#/index.css';
import {test} from 'vitest';

import {expectSteadyButton} from '#/fileField.fixture.tsx';

/*
 * Tests.
 */

test.each(['wide', 'narrow'] as const)(
  'a %s file button, by touch, is as tall once a file is chosen, and offers no Remove',
  async width => {
    await expectSteadyButton(width);
  }
);
