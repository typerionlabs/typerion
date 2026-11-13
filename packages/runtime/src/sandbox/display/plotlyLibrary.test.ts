import {describe, expect, test} from 'vite-plus/test';

import {loadPlotly} from '#/sandbox/display/plotlyLibrary.ts';

/*
 * Tests.
 */

describe('pinned Plotly libraries', () => {
  test('concurrent Python and R bundles each draw their native trace family', async () => {
    const pie = [{type: 'pie', labels: ['North', 'South'], values: [2, 3]}];
    const flow = [
      {type: 'sankey', node: {label: ['Source', 'Target']}, link: {source: [0], target: [1], value: [9]}}
    ];
    const [python, r] = await Promise.all([loadPlotly(pie, '4.1.1'), loadPlotly(flow, '2.25.2')]);
    const pieRoot = document.createElement('div');
    const flowRoot = document.createElement('div');
    document.body.append(pieRoot, flowRoot);
    try {
      await Promise.all([
        python.react(pieRoot, pie, {width: 400, height: 300}, {displayModeBar: false}),
        r.react(flowRoot, flow, {width: 400, height: 300}, {displayModeBar: false})
      ]);
      expect(pieRoot.querySelectorAll('.pielayer .slice path')).toHaveLength(2);
      expect(flowRoot.querySelectorAll('.sankey-link')).toHaveLength(1);
      expect(flowRoot.querySelector('.sankey')?.textContent).toContain('Source');
      expect(flowRoot.querySelector('.sankey')?.textContent).toContain('Target');
    } finally {
      python.purge(pieRoot);
      r.purge(flowRoot);
      pieRoot.remove();
      flowRoot.remove();
    }
  });

  test.each(['4.1.2', '__proto__', '4.1.1/path'])('refuses an unpinned release %s', version => {
    expect(() => loadPlotly([], version)).toThrow();
  });
});
