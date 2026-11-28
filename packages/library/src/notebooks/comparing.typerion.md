---
typerion: 1
title: "Comparing"
summary: "Compare weather counts, rank months by precipitation and show differences from the annual mean."
preview: "legend-altair"
---

<!-- cell intro -->
Choose a chart to compare counts, rank values or show differences from an average.
These examples assume you can draw a chart and use a pick, as covered in [Charts](/examples/charts).
Click a bar in the first chart to pick a weather kind.

The main examples use Vega-Lite in TypeScript, Altair in Python and ggplot2 in R.
The bar charts also include Matplotlib, Plotly and lattice.
Each passes a library's chart to `chart`, which adds pick controls and **Show data**.
Picks here are independent. They do not filter the other charts.
With no categories picked, a category pick includes every category.

## Weather data

The `days` data cell holds Seattle's weather for 2025, from Open-Meteo's historical archive
[@openMeteo]. Each row has a date as `day`, a daily high in °C as `high`, precipitation in millimeters
as `rain`, and a weather code grouped as `kind`: `clear`, `cloudy`, `wet` or `snow`.
The charts label precipitation as rain.

```csv {#days key=day set=kind read=""}
day,high,rain,kind
2025-01-01,7.2,1.4,wet
2025-01-02,7.1,2.4,wet
2025-01-03,7.5,12.1,wet
2025-01-04,8.2,7.9,wet
2025-01-05,9.8,1.4,wet
2025-01-06,8.5,0.0,cloudy
2025-01-07,6.4,0.1,wet
2025-01-08,9.5,2.1,wet
2025-01-09,8.6,0.0,cloudy
2025-01-10,10.0,7.2,wet
2025-01-11,7.9,0.0,cloudy
2025-01-12,7.2,0.3,wet
2025-01-13,4.8,0.0,cloudy
2025-01-14,6.4,0.0,cloudy
2025-01-15,7.2,0.0,cloudy
2025-01-16,6.4,0.1,wet
2025-01-17,6.5,0.3,wet
2025-01-18,6.0,0.0,cloudy
2025-01-19,5.6,0.0,clear
2025-01-20,4.5,0.0,cloudy
2025-01-21,5.6,0.0,cloudy
2025-01-22,4.9,0.0,cloudy
2025-01-23,5.4,0.0,cloudy
2025-01-24,5.9,0.0,cloudy
2025-01-25,5.8,0.0,cloudy
2025-01-26,5.7,0.0,cloudy
2025-01-27,6.3,0.0,clear
2025-01-28,5.8,0.0,cloudy
2025-01-29,6.9,0.0,cloudy
2025-01-30,5.3,1.6,wet
2025-01-31,9.8,19.5,wet
2025-02-01,5.3,1.0,snow
2025-02-02,3.0,5.5,snow
2025-02-03,4.0,1.5,snow
2025-02-04,5.1,0.1,snow
2025-02-05,3.4,4.3,snow
2025-02-06,2.9,11.8,snow
2025-02-07,4.2,0.0,cloudy
2025-02-08,3.7,5.4,snow
2025-02-09,5.4,0.0,cloudy
2025-02-10,4.1,0.2,snow
2025-02-11,1.5,0.0,clear
2025-02-12,4.2,0.0,cloudy
2025-02-13,3.6,0.4,snow
2025-02-14,6.1,0.4,snow
2025-02-15,6.1,2.1,wet
2025-02-16,9.2,6.0,snow
2025-02-17,8.8,7.0,wet
2025-02-18,11.4,0.4,wet
2025-02-19,10.6,7.6,wet
2025-02-20,10.5,0.0,cloudy
2025-02-21,9.7,6.9,wet
2025-02-22,12.1,22.0,wet
2025-02-23,12.6,15.3,wet
2025-02-24,10.3,6.6,wet
2025-02-25,11.4,26.7,wet
2025-02-26,13.5,0.0,cloudy
2025-02-27,16.5,0.0,cloudy
2025-02-28,13.4,0.0,cloudy
2025-03-01,15.8,0.0,cloudy
2025-03-02,10.5,0.1,wet
2025-03-03,11.9,0.4,wet
2025-03-04,9.6,4.2,wet
2025-03-05,10.9,0.0,cloudy
2025-03-06,10.7,0.0,cloudy
2025-03-07,11.1,0.1,wet
2025-03-08,12.4,1.7,wet
2025-03-09,11.8,7.8,wet
2025-03-10,8.9,0.6,wet
2025-03-11,8.7,1.9,wet
2025-03-12,9.6,15.3,wet
2025-03-13,8.6,7.8,wet
2025-03-14,11.6,0.7,wet
2025-03-15,9.3,5.3,wet
2025-03-16,10.7,4.2,wet
2025-03-17,7.9,4.2,wet
2025-03-18,10.0,1.7,snow
2025-03-19,12.0,2.7,wet
2025-03-20,8.7,9.1,wet
2025-03-21,11.3,4.6,wet
2025-03-22,11.3,0.6,wet
2025-03-23,12.3,23.6,wet
2025-03-24,15.3,9.5,wet
2025-03-25,18.2,0.1,wet
2025-03-26,20.7,5.3,wet
2025-03-27,15.9,11.1,wet
2025-03-28,10.9,15.6,wet
2025-03-29,12.7,0.1,wet
2025-03-30,17.6,1.8,wet
2025-03-31,11.1,2.9,wet
2025-04-01,11.6,2.1,wet
2025-04-02,10.9,1.7,wet
2025-04-03,12.7,0.0,cloudy
2025-04-04,15.9,0.0,cloudy
2025-04-05,19.3,0.0,cloudy
2025-04-06,11.8,15.1,wet
2025-04-07,12.8,9.8,wet
2025-04-08,12.2,15.1,wet
2025-04-09,14.2,0.0,cloudy
2025-04-10,18.2,5.1,wet
2025-04-11,11.5,0.0,cloudy
2025-04-12,11.5,1.6,wet
2025-04-13,13.9,0.0,cloudy
2025-04-14,16.0,0.0,cloudy
2025-04-15,15.5,0.0,cloudy
2025-04-16,15.1,0.0,clear
2025-04-17,16.2,0.0,clear
2025-04-18,20.3,0.0,cloudy
2025-04-19,14.4,1.8,wet
2025-04-20,12.7,7.5,wet
2025-04-21,13.5,0.7,wet
2025-04-22,13.7,0.0,cloudy
2025-04-23,16.2,0.0,cloudy
2025-04-24,19.4,0.0,cloudy
2025-04-25,19.3,0.0,cloudy
2025-04-26,17.9,0.0,cloudy
2025-04-27,16.3,0.0,cloudy
2025-04-28,14.9,2.7,wet
2025-04-29,13.6,4.1,wet
2025-04-30,15.4,0.0,cloudy
2025-05-01,21.0,0.0,cloudy
2025-05-02,21.6,0.0,cloudy
2025-05-03,13.9,5.5,wet
2025-05-04,14.9,0.5,wet
2025-05-05,18.2,0.0,clear
2025-05-06,24.3,0.0,cloudy
2025-05-07,17.4,0.0,cloudy
2025-05-08,15.5,0.0,cloudy
2025-05-09,19.5,0.0,cloudy
2025-05-10,17.0,0.2,wet
2025-05-11,16.1,3.3,wet
2025-05-12,17.8,0.8,wet
2025-05-13,18.1,0.0,cloudy
2025-05-14,16.5,0.9,wet
2025-05-15,13.5,2.2,wet
2025-05-16,14.5,2.8,wet
2025-05-17,14.1,11.2,wet
2025-05-18,16.0,1.0,wet
2025-05-19,14.9,8.3,wet
2025-05-20,15.7,0.6,wet
2025-05-21,15.7,3.1,wet
2025-05-22,17.8,0.0,cloudy
2025-05-23,17.7,0.1,wet
2025-05-24,22.0,0.0,cloudy
2025-05-25,21.3,0.0,cloudy
2025-05-26,19.9,0.9,wet
2025-05-27,21.2,0.0,cloudy
2025-05-28,27.8,0.0,clear
2025-05-29,18.9,6.3,wet
2025-05-30,23.6,0.0,cloudy
2025-05-31,15.9,1.3,wet
2025-06-01,17.7,0.0,cloudy
2025-06-02,19.8,0.0,cloudy
2025-06-03,23.1,0.0,cloudy
2025-06-04,21.4,0.1,wet
2025-06-05,23.0,0.0,cloudy
2025-06-06,25.5,0.0,cloudy
2025-06-07,24.7,0.0,cloudy
2025-06-08,29.4,0.0,clear
2025-06-09,28.3,0.0,clear
2025-06-10,26.8,0.0,cloudy
2025-06-11,23.5,0.0,cloudy
2025-06-12,21.5,0.0,cloudy
2025-06-13,18.7,0.0,cloudy
2025-06-14,20.1,0.0,cloudy
2025-06-15,21.2,0.0,cloudy
2025-06-16,24.5,0.0,cloudy
2025-06-17,24.1,0.0,cloudy
2025-06-18,21.0,1.0,wet
2025-06-19,20.0,0.0,cloudy
2025-06-20,17.4,0.2,wet
2025-06-21,16.4,5.9,wet
2025-06-22,20.4,0.0,cloudy
2025-06-23,23.5,0.0,cloudy
2025-06-24,25.1,0.0,cloudy
2025-06-25,21.6,0.2,wet
2025-06-26,19.0,2.7,wet
2025-06-27,19.9,0.2,wet
2025-06-28,22.6,0.0,cloudy
2025-06-29,24.2,0.0,clear
2025-06-30,27.3,0.0,clear
2025-07-01,26.7,0.0,clear
2025-07-02,25.5,0.0,cloudy
2025-07-03,21.9,0.0,cloudy
2025-07-04,24.3,0.0,cloudy
2025-07-05,24.8,0.0,cloudy
2025-07-06,25.0,0.0,cloudy
2025-07-07,27.2,0.0,cloudy
2025-07-08,29.6,0.0,cloudy
2025-07-09,21.9,2.2,wet
2025-07-10,22.2,0.7,wet
2025-07-11,27.4,0.0,cloudy
2025-07-12,26.6,0.0,cloudy
2025-07-13,29.7,0.0,cloudy
2025-07-14,24.6,0.0,cloudy
2025-07-15,29.2,0.0,clear
2025-07-16,33.2,0.0,clear
2025-07-17,28.3,0.0,clear
2025-07-18,24.9,0.0,cloudy
2025-07-19,21.2,0.3,wet
2025-07-20,22.9,0.0,cloudy
2025-07-21,26.4,0.0,cloudy
2025-07-22,26.0,0.0,cloudy
2025-07-23,27.5,0.0,cloudy
2025-07-24,26.0,0.0,cloudy
2025-07-25,22.0,0.5,wet
2025-07-26,23.6,0.0,cloudy
2025-07-27,25.2,0.0,cloudy
2025-07-28,26.6,0.0,clear
2025-07-29,27.6,0.0,clear
2025-07-30,27.4,0.0,cloudy
2025-07-31,27.8,0.0,cloudy
2025-08-01,27.1,0.0,cloudy
2025-08-02,25.7,0.0,cloudy
2025-08-03,23.5,0.0,cloudy
2025-08-04,23.9,0.0,cloudy
2025-08-05,26.1,0.0,cloudy
2025-08-06,21.9,7.8,wet
2025-08-07,20.4,3.4,wet
2025-08-08,22.3,0.0,cloudy
2025-08-09,24.5,0.0,cloudy
2025-08-10,28.3,0.0,clear
2025-08-11,28.6,0.0,clear
2025-08-12,31.6,0.0,clear
2025-08-13,28.7,0.0,cloudy
2025-08-14,25.2,4.9,wet
2025-08-15,20.0,21.7,wet
2025-08-16,22.4,1.5,wet
2025-08-17,22.3,0.0,cloudy
2025-08-18,23.5,0.0,cloudy
2025-08-19,21.9,0.0,cloudy
2025-08-20,21.5,0.0,cloudy
2025-08-21,22.7,0.0,cloudy
2025-08-22,27.2,0.0,clear
2025-08-23,28.6,0.0,cloudy
2025-08-24,30.0,0.0,cloudy
2025-08-25,29.9,0.0,cloudy
2025-08-26,29.3,0.0,cloudy
2025-08-27,26.9,0.0,cloudy
2025-08-28,26.5,0.2,wet
2025-08-29,25.5,0.0,cloudy
2025-08-30,22.8,0.0,cloudy
2025-08-31,22.9,1.4,wet
2025-09-01,22.8,0.0,cloudy
2025-09-02,23.1,0.0,cloudy
2025-09-03,24.0,0.0,cloudy
2025-09-04,24.6,0.0,cloudy
2025-09-05,24.5,0.0,cloudy
2025-09-06,21.6,1.4,wet
2025-09-07,21.9,0.0,cloudy
2025-09-08,21.6,0.0,cloudy
2025-09-09,22.6,0.0,cloudy
2025-09-10,21.9,0.0,clear
2025-09-11,22.3,0.0,cloudy
2025-09-12,21.3,0.0,cloudy
2025-09-13,24.9,0.0,cloudy
2025-09-14,20.3,4.0,wet
2025-09-15,19.5,0.0,cloudy
2025-09-16,30.9,0.0,cloudy
2025-09-17,24.6,0.0,clear
2025-09-18,20.5,0.0,cloudy
2025-09-19,22.2,0.0,clear
2025-09-20,24.5,0.0,cloudy
2025-09-21,19.1,14.5,wet
2025-09-22,19.7,0.0,cloudy
2025-09-23,20.3,0.0,cloudy
2025-09-24,19.6,0.0,clear
2025-09-25,16.8,0.0,cloudy
2025-09-26,20.4,0.0,cloudy
2025-09-27,21.8,0.4,wet
2025-09-28,22.4,0.0,cloudy
2025-09-29,17.3,11.3,wet
2025-09-30,20.4,4.3,wet
2025-10-01,17.2,5.2,wet
2025-10-02,19.5,0.5,wet
2025-10-03,16.5,0.0,cloudy
2025-10-04,16.3,0.6,wet
2025-10-05,16.0,0.0,cloudy
2025-10-06,17.9,0.0,cloudy
2025-10-07,21.2,0.0,cloudy
2025-10-08,15.5,0.1,wet
2025-10-09,15.4,1.0,wet
2025-10-10,16.0,2.4,wet
2025-10-11,13.8,2.3,wet
2025-10-12,12.9,7.0,wet
2025-10-13,13.2,1.1,wet
2025-10-14,12.9,0.0,cloudy
2025-10-15,13.6,0.0,cloudy
2025-10-16,14.0,0.0,cloudy
2025-10-17,14.8,1.3,wet
2025-10-18,11.8,8.0,wet
2025-10-19,15.2,5.3,wet
2025-10-20,14.7,0.0,cloudy
2025-10-21,14.0,0.0,cloudy
2025-10-22,15.9,0.2,wet
2025-10-23,16.4,0.0,cloudy
2025-10-24,14.9,25.3,wet
2025-10-25,12.9,8.0,wet
2025-10-26,9.3,9.8,wet
2025-10-27,11.9,1.6,wet
2025-10-28,12.5,5.1,wet
2025-10-29,14.3,2.9,wet
2025-10-30,10.8,0.0,cloudy
2025-10-31,12.2,16.6,wet
2025-11-01,15.9,20.3,wet
2025-11-02,12.9,0.0,cloudy
2025-11-03,9.7,3.1,wet
2025-11-04,12.8,0.7,wet
2025-11-05,14.2,13.6,wet
2025-11-06,14.1,22.1,wet
2025-11-07,13.1,0.0,cloudy
2025-11-08,13.3,0.0,cloudy
2025-11-09,15.0,0.0,cloudy
2025-11-10,15.2,3.3,wet
2025-11-11,11.9,0.0,cloudy
2025-11-12,12.6,4.2,wet
2025-11-13,14.2,10.2,wet
2025-11-14,11.5,27.8,wet
2025-11-15,13.0,0.5,wet
2025-11-16,12.3,4.7,wet
2025-11-17,12.1,8.6,wet
2025-11-18,9.5,0.0,cloudy
2025-11-19,10.9,0.0,cloudy
2025-11-20,11.9,2.5,wet
2025-11-21,10.8,0.0,cloudy
2025-11-22,11.1,0.2,wet
2025-11-23,10.8,4.4,wet
2025-11-24,8.7,4.4,wet
2025-11-25,7.3,12.9,wet
2025-11-26,9.3,1.6,wet
2025-11-27,10.8,16.6,wet
2025-11-28,10.3,0.2,wet
2025-11-29,8.1,0.0,cloudy
2025-11-30,7.1,0.0,cloudy
2025-12-01,7.5,0.2,wet
2025-12-02,8.9,4.0,wet
2025-12-03,7.5,0.4,wet
2025-12-04,8.0,12.9,wet
2025-12-05,12.9,14.7,wet
2025-12-06,11.5,0.2,wet
2025-12-07,12.7,8.8,wet
2025-12-08,13.3,31.5,wet
2025-12-09,11.1,14.0,wet
2025-12-10,14.1,28.9,wet
2025-12-11,13.5,10.9,wet
2025-12-12,12.5,0.0,cloudy
2025-12-13,12.6,0.0,cloudy
2025-12-14,12.4,3.2,wet
2025-12-15,14.5,16.9,wet
2025-12-16,12.8,19.0,wet
2025-12-17,12.1,15.7,wet
2025-12-18,11.1,10.3,wet
2025-12-19,7.7,0.0,cloudy
2025-12-20,8.0,6.6,wet
2025-12-21,9.6,1.5,wet
2025-12-22,10.1,12.4,wet
2025-12-23,6.8,0.0,cloudy
2025-12-24,9.1,4.1,wet
2025-12-25,6.7,3.0,wet
2025-12-26,7.4,12.3,snow
2025-12-27,5.6,0.5,snow
2025-12-28,5.2,0.1,wet
2025-12-29,5.7,0.1,wet
2025-12-30,6.8,0.0,cloudy
2025-12-31,5.7,0.0,cloudy
```

<!-- cell magnitude -->
## Compare counts and groups

Start with bars to compare weather-kind counts.
Then use separate panels to compare daily highs without overlapping the groups.

<!-- cell bars -->
### Bars and legends

A bar's height shows the number of days in a weather kind.
Vega-Lite, Altair and ggplot2 count the rows within the chart.
Matplotlib, Plotly and lattice receive counts calculated before drawing.
Click a bar or use the checkboxes below its chart to pick a kind.
Altair's `color` pick also supports clicking a legend entry.

```ts {#bars-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaBars = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's days of 2025 by kind, drawn with Vega-Lite",
    height: 160,
    data: {values: rows.map(({kind}) => ({kind}))},
    mark: 'bar',
    encoding: {
      x: {field: 'kind', type: 'nominal', title: 'Kind', sort: ['clear', 'cloudy', 'wet', 'snow']},
      y: {aggregate: 'count', title: 'Days'}
    }
  },
  {pick: 'x', label: 'Kinds, Vega-Lite'}
);
```

```python {#legend-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'kind': row['kind'], 'high': row['high']} for row in rows]
altair_legend = chart(alt.Chart(alt.Data(values=values)).mark_bar().encode(
    x=alt.X('kind:N', title='Kind'),
    y=alt.Y('count():Q', title='Days'),
    color=alt.Color('kind:N', title='Kind'),
).properties(description="Seattle's days of 2025 by kind, drawn with Altair", height=160, width='container'),
    pick='color', label='Kinds, Altair legend')

__all__ = ['altair_legend']
```

```r {#bars-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$kind <- factor(days$kind, levels = c("clear", "cloudy", "wet", "snow"))
ggplot_bars <- typerion::chart(
  ggplot(days, aes(kind)) + geom_bar() + labs(x = "Kind", y = "Days"),
  pick = "x", label = "Kinds, ggplot2"
)
```

```python {#kinds-matplotlib read="code output"}
import matplotlib.pyplot as plt
from typerion.view import chart
from cell.days import rows

kinds = ['clear', 'cloudy', 'wet', 'snow']
figure, axes = plt.subplots(figsize=(7, 2.4))
axes.bar(kinds, [sum(row['kind'] == kind for row in rows) for kind in kinds])
axes.set_xlabel('Kind')
axes.set_ylabel('Days')
figure.tight_layout()
matplotlib_kinds = chart(figure, alt="Seattle's days of 2025 by kind, drawn with Matplotlib", pick='x', label='Kinds, Matplotlib')

__all__ = ['matplotlib_kinds']
```

```python {#kinds-plotly read="code output"}
import pandas as pd
import plotly.express as px
from typerion.view import chart
from cell.days import rows

kinds = ['clear', 'cloudy', 'wet', 'snow']
counts = pd.DataFrame({'Kind': kinds, 'Days': [sum(row['kind'] == kind for row in rows) for kind in kinds]})
plotly_kinds = chart(px.bar(counts, x='Kind', y='Days', title="Seattle's days of 2025 by kind"), pick='x', label='Kinds, Plotly')

__all__ = ['plotly_kinds']
```

```r {#kinds-lattice read="code output"}
days <- cell.days::rows
counts <- as.data.frame(table(kind = factor(days$kind, levels = c("clear", "cloudy", "wet", "snow"))), responseName = "days")
lattice_kinds <- typerion::chart(
  lattice::barchart(days ~ kind, counts, xlab = "Kind", ylab = "Days"),
  alt = "Seattle's days of 2025 by kind, drawn with lattice", pick = "x", label = "Kinds, lattice",
  width = 7, height = 2.4
)
```

<!-- cell multiples -->
### Small multiples

Small multiples give each weather kind a panel, with shared date and temperature scales.
This keeps the groups separate while preserving direct comparisons.
The `facet` encoding or `facet_wrap` splits the rows into panels.
Drag horizontally in a panel to pick a date range across that chart's panels.
Reset the range to include the whole year.

```ts {#panels-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaPanels = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's daily highs in 2025, a panel for each kind of day, drawn with Vega-Lite",
    width: 240,
    height: 90,
    data: {values: rows.map(({day, high, kind}) => ({day, high, kind}))},
    mark: {type: 'point', size: 8},
    encoding: {
      x: {field: 'day', type: 'temporal', title: 'Day'},
      y: {field: 'high', type: 'quantitative', title: 'High (°C)'},
      facet: {field: 'kind', columns: 2, title: null}
    }
  },
  {pick: 'x', label: 'Days, Vega-Lite'}
);
```

```python {#panels-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'day': row['day'], 'high': row['high'], 'kind': row['kind']} for row in rows]
altair_panels = chart(alt.Chart(alt.Data(values=values)).mark_point(size=8).encode(
    x=alt.X('day:T', title='Day'),
    y=alt.Y('high:Q', title='High (°C)'),
    facet=alt.Facet('kind:N', columns=2, title=None),
).properties(description="Seattle's daily highs in 2025, a panel for each kind of day, drawn with Altair", width=240, height=90),
    pick='x', label='Days, Altair')

__all__ = ['altair_panels']
```

```r {#panels-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$day <- as.Date(days$day)
ggplot_panels <- typerion::chart(
  ggplot(days, aes(day, high)) + geom_point(size = 0.4) + facet_wrap(~kind, ncol = 2) + labs(x = "Day", y = "High (°C)"),
  alt = "Seattle's daily highs in 2025, a panel for each kind of day, drawn with ggplot2", pick = "x",
  label = "Days, ggplot2", width = 7, height = 3.4
)
```

<!-- cell ranking -->
## Rank values

Sorting months by total precipitation makes the wettest and driest months easier to compare than calendar order does.

<!-- cell ranked -->
### Sorted bars

Sum `rain` for each month, then order the bars from wettest to driest.
Vega-Lite and Altair sort the month axis with `'-x'`.
R uses `reorder(month, rain)`.
Choose **Edit a copy** to open Edit mode, then reverse the sort to put the driest month first.
Click a bar or drag vertically across several bars to pick months.

```ts {#ranked-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const vegaRanked = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's rain in each month of 2025, wettest first, drawn with Vega-Lite",
    height: 220,
    data: {values: rows.map(({day, rain}) => ({month: MONTHS[Number(day.slice(5, 7)) - 1], rain}))},
    mark: 'bar',
    encoding: {
      x: {aggregate: 'sum', field: 'rain', type: 'quantitative', title: 'Rain (mm)'},
      y: {field: 'month', type: 'nominal', sort: '-x', title: 'Month'}
    }
  },
  {pick: 'y', label: 'Months, Vega-Lite'}
);
```

```python {#ranked-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
values = [{'month': MONTHS[int(row['day'][5:7]) - 1], 'rain': row['rain']} for row in rows]
altair_ranked = chart(alt.Chart(alt.Data(values=values)).mark_bar().encode(
    x=alt.X('sum(rain):Q', title='Rain (mm)'),
    y=alt.Y('month:N', sort='-x', title='Month'),
).properties(description="Seattle's rain in each month of 2025, wettest first, drawn with Altair", height=220, width='container'),
    pick='y', label='Months, Altair')

__all__ = ['altair_ranked']
```

```r {#ranked-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$month <- month.abb[as.integer(format(as.Date(days$day), "%m"))]
months <- aggregate(rain ~ month, data = days, FUN = sum)
ggplot_ranked <- typerion::chart(
  ggplot(months, aes(rain, reorder(month, rain))) + geom_col() + labs(x = "Rain (mm)", y = "Month"),
  pick = "y", label = "Months, ggplot2"
)
```

<!-- cell deviation -->
## Compare with an average

Use zero as a common reference to distinguish months above and below the annual mean.

<!-- cell diverging -->
### Diverging bars

Each bar shows a month's mean daily high minus the annual mean daily high.
Calculate the annual mean from all days, then subtract it from each monthly mean.
This weights each day equally, rather than giving short and long months equal weight.
Negative bars mark months below the annual mean. Click a bar to pick its month.

```ts {#diverging-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const vegaDiverging = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's monthly mean daily highs relative to the 2025 annual mean, drawn with Vega-Lite",
    height: 180,
    data: {values: rows.map(({day, high}) => ({month: MONTHS[Number(day.slice(5, 7)) - 1], high}))},
    transform: [
      {joinaggregate: [{op: 'mean', field: 'high', as: 'year'}]},
      {aggregate: [{op: 'mean', field: 'high', as: 'average'}], groupby: ['month', 'year']},
      {calculate: 'datum.average - datum.year', as: 'difference'}
    ],
    mark: 'bar',
    encoding: {
      x: {field: 'month', type: 'ordinal', sort: MONTHS, title: 'Month'},
      y: {field: 'difference', type: 'quantitative', title: 'Difference from annual mean (°C)'}
    }
  },
  {pick: 'x', label: 'Months, Vega-Lite'}
);
```

```python {#diverging-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
values = [{'month': MONTHS[int(row['day'][5:7]) - 1], 'high': row['high']} for row in rows]
altair_diverging = chart(alt.Chart(alt.Data(values=values)).transform_joinaggregate(
    year='mean(high)',
).transform_aggregate(
    average='mean(high)', groupby=['month', 'year'],
).transform_calculate(
    difference='datum.average - datum.year',
).mark_bar().encode(
    x=alt.X('month:O', sort=MONTHS, title='Month'),
    y=alt.Y('difference:Q', title='Difference from annual mean (°C)'),
).properties(description="Seattle's monthly mean daily highs relative to the 2025 annual mean, drawn with Altair", height=180, width='container'),
    pick='x', label='Months, Altair')

__all__ = ['altair_diverging']
```

```r {#diverging-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$month <- factor(month.abb[as.integer(format(as.Date(days$day), "%m"))], levels = month.abb)
months <- aggregate(high ~ month, data = days, FUN = mean)
months$difference <- months$high - mean(days$high)
ggplot_diverging <- typerion::chart(
  ggplot(months, aes(month, difference)) + geom_col() + labs(x = "Month", y = "Difference from annual mean (°C)"),
  pick = "x", label = "Months, ggplot2"
)
```

```bibtex {.references}
@misc{openMeteo,
  author = {{Open-Meteo}},
  title = {Historical Weather API},
  year = {2026},
  url = {https://open-meteo.com/en/docs/historical-weather-api},
  license = {CC BY 4.0}
}
```

```toml {.lock}
[pypi]
plotly = {version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3"}

[resolved.pypi]
narwhals = {version = "2.18.1", sha256 = "1cc4f6985e9d93cd427ea20ff8248d0b6ef9ba385971162462bfb2666aea737f"}
packaging = {version = "26.1", sha256 = "565acbbea54da30348b6d68b6a54373e6f777987db9f1db6966b4b3a5060d303"}
plotly = {version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3", root = true, closure_sha256 = "5f5e5e216852d457db7af053d318f40420eac0082246cca599a6171cf2921bfd"}
```
