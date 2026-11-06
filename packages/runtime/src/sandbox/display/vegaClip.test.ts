import {describe, expect, test} from 'vite-plus/test';

import {clipSetDomains} from '#/sandbox/display/vegaClip.ts';

/*
 * Tests.
 */

describe('clipSetDomains', () => {
  test("clips a mark whose axis sets its domain, in a layer that shares it too, and keeps the author's own clip", () => {
    const x = {field: 'x', type: 'quantitative', scale: {domain: [0, 5]}};
    expect(clipSetDomains({mark: 'circle', encoding: {x}}).mark).toEqual({type: 'circle', clip: true});
    expect(clipSetDomains({mark: {type: 'line', clip: false}, encoding: {x}}).mark).toEqual({
      type: 'line',
      clip: false
    });
    const layered = clipSetDomains({encoding: {x}, layer: [{mark: 'line'}, {mark: {type: 'rule'}}]});
    expect(layered.layer).toEqual([{mark: {type: 'line', clip: true}}, {mark: {type: 'rule', clip: true}}]);
    const bounded = {mark: 'bar', encoding: {y: {field: 'y', scale: {domainMax: 10}}}};
    expect(clipSetDomains(bounded).mark).toEqual({type: 'bar', clip: true});
  });

  test('leaves a chart whose domains Vega-Lite chooses as it is, so a point on the edge stays whole', () => {
    const spec = {
      hconcat: [
        {mark: 'point', encoding: {x: {field: 'x', type: 'quantitative', scale: {zero: false}}}},
        {mark: 'bar', encoding: {color: {field: 'c', scale: {domain: ['a', 'b']}}}}
      ]
    };
    expect(clipSetDomains(spec)).toEqual(spec);
  });
});
