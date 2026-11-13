import {describe, expect, test} from 'vite-plus/test';

import {attachHover} from '#/sandbox/display/chartHover.ts';
import {computePlotlyLines, readPlotlyMarks} from '#/sandbox/display/plotlyHover.ts';
import {loadPlotly} from '#/sandbox/display/plotlyLibrary.ts';

describe('Plotly hover', () => {
  test('keyboard details follow the real scatter marks and their screen positions', async () => {
    const data = [{type: 'scatter', mode: 'markers', x: [2, 8], y: [3, 7]}];
    const layout = {
      width: 400,
      height: 300,
      margin: {l: 40, r: 40, t: 40, b: 40},
      xaxis: {range: [0, 10], title: {text: 'Distance'}},
      yaxis: {range: [0, 10], title: {text: 'Height'}}
    };
    const naming = {templates: [], layout};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    const hover = attachHover(plot, () => readPlotlyMarks(plot, naming), 'library', 'Scatter');
    try {
      const marks = readPlotlyMarks(plot, naming);
      expect(marks).toHaveLength(2);
      expect(marks[0].lines).toEqual(['Distance: 2', 'Height: 3']);
      expect(marks[1].lines).toEqual(['Distance: 8', 'Height: 7']);
      expect(marks[0].point).toEqual({series: 0, index: 0});
      expect(marks[0].x).toBeLessThan(marks[1].x);
      expect(marks[0].y).toBeGreaterThan(marks[1].y);
      plot.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      expect(hover.readStepped()?.lines).toEqual(marks[0].lines);
      plot.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      expect(hover.readStepped()?.lines).toEqual(marks[1].lines);
      expect(computePlotlyLines(plot, {curveNumber: 0, pointNumber: 1}, naming)).toEqual(marks[1].lines);
      const templateNaming = {layout, templates: ['travel_distance=%{x}<br>height=%{y}<extra></extra>']};
      expect(computePlotlyLines(plot, {curveNumber: 0, pointNumber: 1}, templateNaming)).toEqual([
        'Travel distance: 8',
        'Height: 7'
      ]);
    } finally {
      hover.dispose();
      library.purge(plot);
      plot.remove();
    }
  });

  test('pie keyboard marks keep slice identities after Plotly sorts the slices', async () => {
    const data = [{type: 'pie', labels: ['Small', 'Large'], values: [1, 4], hole: 0.4}];
    const layout = {width: 400, height: 300};
    const naming = {templates: [], layout};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      const marks = readPlotlyMarks(plot, naming);
      expect(marks).toHaveLength(2);
      const large = marks.find(mark => mark.point?.index === 1);
      expect(large?.lines).toEqual(['Label: Large', 'Value: 4']);
      expect(computePlotlyLines(plot, {curveNumber: 0, pointNumber: 1}, naming)).toEqual(large?.lines);
      const rect = plot.getBoundingClientRect();
      expect(large?.x).toBeGreaterThan(rect.left);
      expect(large?.x).toBeLessThan(rect.right);
      expect(large?.y).toBeGreaterThan(rect.top);
      expect(large?.y).toBeLessThan(rect.bottom);
    } finally {
      library.purge(plot);
      plot.remove();
    }
  });

  test('Sankey links expose their actual source, target, and value', async () => {
    const data = [
      {type: 'sankey', node: {label: ['Coal', 'Power']}, link: {source: [0], target: [1], value: [7]}}
    ];
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(
      element,
      data,
      {width: 400, height: 300},
      {displayModeBar: false, responsive: false}
    );
    try {
      const naming = {templates: [], layout: {}};
      const marks = readPlotlyMarks(plot, naming);
      expect(marks.some(mark => mark.lines.join('|') === 'From: Coal|To: Power|Value: 7')).toBe(true);
      expect(
        computePlotlyLines(plot, {curveNumber: 0, pointNumber: 0, source: {}, target: {}}, naming)
      ).toEqual(['From: Coal', 'To: Power', 'Value: 7']);
    } finally {
      library.purge(plot);
      plot.remove();
    }
  });

  test('bar touch bounds cover the drawn bar, not only its endpoint', async () => {
    const data = [{type: 'bar', x: ['A'], y: [6]}];
    const layout = {width: 400, height: 300, yaxis: {range: [0, 10]}};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      const marks = readPlotlyMarks(plot, {templates: [], layout});
      const path = plot.querySelector<SVGPathElement>('.barlayer path');
      if (marks[0]?.box === undefined || path === null) {
        throw new Error('Plotly did not draw the bar and its hover bounds.');
      }
      const drawn = path.getBoundingClientRect();
      expect(marks[0].box.left).toBeCloseTo(drawn.left, 0);
      expect(marks[0].box.right).toBeCloseTo(drawn.right, 0);
      expect(marks[0].box.top).toBeCloseTo(drawn.top, 0);
      expect(marks[0].box.bottom).toBeCloseTo(drawn.bottom, 0);
    } finally {
      library.purge(plot);
      plot.remove();
    }
  });

  test('3D hover details read the actual scene axes rather than absent flat axes', async () => {
    const data = [{type: 'scatter3d', mode: 'markers', x: [0, 4], y: [1, 5], z: [2, 6]}];
    const layout = {width: 400, height: 400, scene: {xaxis: {title: {text: 'Length'}}}};
    const naming = {templates: [], layout};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      expect(computePlotlyLines(plot, {curveNumber: 0, pointNumber: 0}, naming)).toEqual([
        'Length: 0',
        'Y: 1',
        'Z: 2'
      ]);
    } finally {
      library.purge(plot);
      plot.remove();
    }
  });
});
