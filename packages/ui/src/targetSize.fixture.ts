import axe from 'axe-core';

/*
 * Helpers.
 */

/**
 * The selectors of what in `root` fails WCAG 2.5.8: a pointer target under 24 by 24 CSS pixels whose
 * 24 pixel circle also overlaps a neighbour's. Axe measures the laid-out boxes, so what it reports is
 * what a finger or pointer meets.
 */
export async function findSmallTargets(root: Element): Promise<string[]> {
  const results = await axe.run(root, {runOnly: ['target-size']});
  return results.violations.flatMap(violation => violation.nodes.map(node => node.target.join(' ')));
}
