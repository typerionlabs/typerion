import '#/index.css';
import {computePointAlong, swipeFinger} from '@typerionlabs/ui/testing/pointer';
import {test} from 'vitest';

import {expectCitationReturn} from '#/notebookArticle.fixture.tsx';

/*
 * Constants.
 */

/** Just above a citation's box, where a finger's touch still lands on it. */
const CITATION_MISS_PX = 4;

/*
 * Tests.
 */

test('returns from a cited source to the actual second citation after a touch beside it', async () => {
  await expectCitationReturn(async citation => {
    citation.element().scrollIntoView({block: 'center'});
    const center = computePointAlong(citation.element(), 0.5);
    const point = {...center, y: citation.element().getBoundingClientRect().top - CITATION_MISS_PX};
    await swipeFinger(point, point);
  });
});
