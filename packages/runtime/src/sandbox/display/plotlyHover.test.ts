import {describe, expect, test} from 'vite-plus/test';

import {attachHover} from '#/sandbox/display/chartHover.ts';
import {computePlotlyLines, readPlotlyMarks} from '#/sandbox/display/plotlyHover.ts';
import {loadPlotly} from '#/sandbox/display/plotlyLibrary.ts';

/*
 * Tests.
 */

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

  test.each(['scatter', 'scattergl'] as const)(
    'generated %s coordinates retain their marks and details',
    async type => {
      const data = [
        {type, mode: 'markers', y: [3, 7], x0: 2, dx: 3},
        {type, mode: 'markers', x: [1, 8], y0: 4, dy: 2}
      ];
      const layout = {width: 400, height: 300, xaxis: {range: [0, 10]}, yaxis: {range: [0, 10]}};
      const naming = {templates: [], layout};
      const library = await loadPlotly(data, '4.1.1');
      const element = document.createElement('div');
      document.body.append(element);
      const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
      const hover = attachHover(plot, () => readPlotlyMarks(plot, naming), 'library', 'Scatter');
      try {
        const marks = readPlotlyMarks(plot, naming);
        const subplot = plot._fullLayout._plots?.xy;
        if (subplot === undefined) {
          throw new Error('The native generated-coordinate subplot was not drawn.');
        }
        expect(marks.map(mark => mark.point)).toEqual([
          {series: 0, index: 0},
          {series: 0, index: 1},
          {series: 1, index: 0},
          {series: 1, index: 1}
        ]);
        expect(marks.map(mark => mark.lines.slice(-2))).toEqual([
          ['X: 2', 'Y: 3'],
          ['X: 5', 'Y: 7'],
          ['X: 1', 'Y: 4'],
          ['X: 8', 'Y: 6']
        ]);
        const bounds = plot.getBoundingClientRect();
        const expected = [
          [2, 3],
          [5, 7],
          [1, 4],
          [8, 6]
        ] as const;
        for (const [index, [x, y]] of expected.entries()) {
          expect(marks[index].x).toBeCloseTo(
            bounds.left + subplot.xaxis._offset + (subplot.xaxis._length * x) / 10,
            1
          );
          expect(marks[index].y).toBeCloseTo(
            bounds.top + subplot.yaxis._offset + subplot.yaxis._length * (1 - y / 10),
            1
          );
        }
        plot.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
        expect(hover.readStepped()?.lines.slice(-2)).toEqual(['X: 2', 'Y: 3']);
      } finally {
        hover.dispose();
        library.purge(plot);
        plot.remove();
      }
    }
  );

  test('histogram details interpret a native binNumber without a point index', async () => {
    const data = [{type: 'histogram', x: [0.2, 1.2, 1.3], xbins: {start: 0, end: 2, size: 1}}];
    const layout = {width: 400, height: 300};
    const naming = {templates: [], layout};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      expect(computePlotlyLines(plot, {curveNumber: 0, binNumber: 1}, naming)).toContain('Count: 2');
    } finally {
      library.purge(plot);
      plot.remove();
    }
  });

  test('heatmap details interpret a native row and column index', async () => {
    const data = [
      {
        type: 'heatmap',
        x: [10, 20],
        y: [30, 40],
        z: [
          [1, 2],
          [3, 4]
        ]
      }
    ];
    const layout = {width: 400, height: 300};
    const naming = {templates: [], layout};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      expect(computePlotlyLines(plot, {curveNumber: 0, pointNumber: [1, 1]}, naming)).toEqual([
        'X: 20',
        'Y: 40',
        'Z: 4'
      ]);
    } finally {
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

  test('geographic marks keep original row indices and projected screen positions across missing coordinates', async () => {
    const data = [{type: 'scattergeo', mode: 'markers', lon: [-100, null, 10], lat: [40, null, 50]}];
    const layout = {width: 400, height: 300, geo: {visible: false}};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      const marks = readPlotlyMarks(plot, {templates: [], layout});
      expect(marks.map(mark => mark.point)).toEqual([
        {series: 0, index: 0},
        {series: 0, index: 2}
      ]);
      expect(marks.map(mark => mark.lines)).toEqual([
        ['Longitude: -100', 'Latitude: 40'],
        ['Longitude: 10', 'Latitude: 50']
      ]);
      const points = plot.querySelectorAll('.scattergeo .point');
      for (const [index, mark] of marks.entries()) {
        const box = points[index].getBoundingClientRect();
        expect(mark.x).toBeCloseTo(box.left + box.width / 2, 0);
        expect(mark.y).toBeCloseTo(box.top + box.height / 2, 0);
      }
    } finally {
      library.purge(plot);
      plot.remove();
    }
  });

  test('hierarchy marks use input indices across traces and exclude the synthetic root', async () => {
    const data = [
      {
        type: 'treemap',
        labels: ['Small', 'Large'],
        parents: ['', ''],
        values: [1, 5],
        domain: {x: [0, 0.45]}
      },
      {
        type: 'treemap',
        labels: ['Second', 'Child'],
        parents: ['', 'Second'],
        values: [3, 2],
        domain: {x: [0.55, 1]}
      }
    ];
    const layout = {width: 600, height: 300};
    const library = await loadPlotly(data, '4.1.1');
    const element = document.createElement('div');
    document.body.append(element);
    const plot = await library.react(element, data, layout, {displayModeBar: false, responsive: false});
    try {
      const marks = readPlotlyMarks(plot, {templates: [], layout});
      expect(marks).toHaveLength(4);
      expect(marks.find(mark => mark.lines.includes('Name: Small'))?.point).toEqual({series: 0, index: 0});
      expect(marks.find(mark => mark.lines.includes('Name: Large'))?.point).toEqual({series: 0, index: 1});
      expect(marks.find(mark => mark.lines.includes('Name: Child'))?.point).toEqual({series: 1, index: 1});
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
