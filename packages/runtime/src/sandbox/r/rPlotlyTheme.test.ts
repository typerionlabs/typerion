import {afterAll, expect, test} from 'vite-plus/test';

import {disposers, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import {CATEGORY_COLORS} from '#/theme.ts';

/*
 * Constants.
 */

const LOAD_MS = 300_000;
const PACKAGES = {
  plotly: {
    version: '4.12.1',
    sha256: '771184a397887c6336f1cb6c35e0f1e8e4c781e0eaad26413b8de7c27044d5da'
  }
};
const SOURCE = `library(plotly)
library(ggplot2)
data <- data.frame(x = c(1, 2), y = c(3, 4), kind = c("A", "B"))
`;

/*
 * Tests.
 */

afterAll(() => {
  for (const dispose of disposers) {
    dispose();
  }
});

test(
  'R Plotly resolves defaults before conversion and preserves authored hues and alpha',
  async () => {
    const runtime = startRuntime();
    const cases = [
      ['default', 'widget <- ggplotly(ggplot(data, aes(x, y, colour = kind)) + geom_point(alpha = 0.4))'],
      ['single', 'widget <- ggplotly(ggplot(data, aes(x, y)) + geom_point())'],
      [
        'author',
        'widget <- ggplotly(ggplot(data, aes(x, y, colour = kind)) + geom_point(alpha = 0.4) + scale_colour_manual(values = c("#F8766D", "#00BFC4")))'
      ],
      ['black', 'widget <- ggplotly(ggplot(data, aes(x, y)) + geom_point(colour = "black", alpha = 0.3))'],
      ['plotly', 'widget <- plot_ly(data, x = ~x, y = ~y, color = ~kind, type = "scatter", mode = "markers")']
    ] as const;
    await runAndWait(
      runtime,
      cases.map(([name, body]) => ({
        name,
        language: 'r',
        packages: PACKAGES,
        source: `${SOURCE}${body}\ntyperion::chart(widget)`
      }))
    );
    const colors = Object.fromEntries(
      cases.map(([name]) => {
        const result = runtime.messages.find(
          message => message.type === 'cell-finished' && message.name === name
        );
        if (result?.type !== 'cell-finished' || result.display?.kind !== 'plotly') {
          throw new Error(`${name}: ${JSON.stringify(runtime.messages)}`);
        }
        const figure = JSON.parse(result.display.figureJson) as {
          data: {marker: {color: string; opacity?: number}}[];
        };
        return [name, figure.data.map(trace => trace.marker)];
      })
    );
    const rgb = CATEGORY_COLORS.slice(0, 2).map(color => {
      const value = Number.parseInt(color.slice(1), 16);
      return `rgba(${value >>> 16},${(value >>> 8) & 255},${value & 255},1)`;
    });
    expect(colors.default).toEqual(rgb.map(color => expect.objectContaining({color, opacity: 0.4})));
    expect(colors.single).toEqual([expect.objectContaining({color: rgb[0]})]);
    expect(colors.plotly).toEqual(rgb.map(color => expect.objectContaining({color})));
    expect(colors.author).toEqual(
      ['rgba(248,118,109,1)', 'rgba(0,191,196,1)'].map(color =>
        expect.objectContaining({color, opacity: 0.4})
      )
    );
    expect(colors.black).toEqual([expect.objectContaining({color: 'rgba(0,0,0,1)', opacity: 0.3})]);
  },
  LOAD_MS
);
