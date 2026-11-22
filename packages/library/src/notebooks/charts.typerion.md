---
typerion: 1
title: "Charts"
summary: "One pick across chart libraries and languages, with zoom, pan and 3D."
preview: "series-plotly"
---

<!-- cell intro -->
Make a chart an input, then use its pick to filter another cell's data. The examples assume you can
import a cell's rows and draw a chart in TypeScript, Python or R.

Drag across a chart or use the controls under it to pick values in the data's own units.
Cells that read the pick run again when it changes.

The data is a year of Seattle's weather, 2025, from Open-Meteo's historical archive [@openMeteo]: each
day's high in °C, rain in millimeters and weather code grouped into `clear`, `cloudy`, `wet` or `snow`.
For examples organized by chart type, see [Over time and spread](/examples/over-time-and-spread),
[Comparing](/examples/comparing), [Parts and flows](/examples/parts-and-flows) and [Maps](/examples/maps).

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

<!-- cell libraries -->
## Picking a date range

These charts draw the same daily highs with independent picks. Drag across one or set its dates
to select a range. In TypeScript, pass `{pick: 'x'}` as an options object. Python uses `pick='x'`,
and R uses `pick = "x"`.

The examples use each library's own chart object. Typerion reads its axes so the range contains
dates in every language.

```ts {#vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

// Vega-Lite, in TypeScript. The pick is typed by the spec: a temporal axis gives Dates.
export const vegaDays = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's daily high through 2025, drawn with Vega-Lite",
    height: 160,
    data: {values: rows.map(({day, high}) => ({day, high}))},
    mark: {type: 'line', strokeWidth: 1},
    encoding: {
      x: {field: 'day', type: 'temporal', title: 'Day'},
      y: {field: 'high', type: 'quantitative', title: 'High (°C)'}
    }
  },
  {pick: 'x', label: 'Days, Vega-Lite'}
);
```

```python {#altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

# Altair, in Python. The pick's range is a pair of dates.
values = [{'day': row['day'], 'high': row['high']} for row in rows]
altair_days = chart(alt.Chart(alt.Data(values=values)).mark_line(strokeWidth=1).encode(
    x=alt.X('day:T', title='Day'),
    y=alt.Y('high:Q', title='High (°C)'),
).properties(description="Seattle's daily high through 2025, drawn with Altair", height=160, width='container'),
    pick='x', label='Days, Altair')

__all__ = ['altair_days']
```

```python {#matplotlib read="code output"}
import matplotlib.pyplot as plt
from datetime import date
from typerion.view import chart
from cell.days import rows

# Matplotlib, in Python. It draws an SVG, and the pick is read from its axes, as dates.
figure, axes = plt.subplots(figsize=(7, 2.2))
axes.plot([date.fromisoformat(row['day']) for row in rows], [row['high'] for row in rows], linewidth=1)
axes.set_xlabel('Day')
axes.set_ylabel('High (°C)')
figure.tight_layout()
matplotlib_days = chart(figure, alt="Seattle's daily high through 2025, drawn with Matplotlib", pick='x', label='Days, Matplotlib')

__all__ = ['matplotlib_days']
```

```r {#base shares="" read="code output"}
# Base R's own plot. The pick is read from the plot's coordinates, and from the Dates its axis drew.
days <- cell.days::rows
base_days <- typerion::chart({
  # Narrow margins, since the plot is short.
  par(mar = c(4, 4, 1, 1))
  plot(as.Date(days$day), days$high, type = "l", xlab = "Day", ylab = "High (°C)")
}, alt = "Seattle's daily high through 2025, drawn with base R", pick = "x", label = "Days, base R",
  width = 7, height = 2.2)
```

```r {#lattice shares="" read="code output"}
# lattice, in R. The pick is read from its panel's limits.
days <- cell.days::rows
days$day <- as.Date(days$day)
lattice_days <- typerion::chart(
  lattice::xyplot(high ~ day, data = days, type = "l", xlab = "Day", ylab = "High (°C)"),
  alt = "Seattle's daily high through 2025, drawn with lattice", pick = "x", label = "Days, lattice",
  width = 7, height = 2.2
)
```

```r {#ggplot shares=ggplot_days:import('typerion:view').Pick<Date> read="code output"}
library(ggplot2)

# ggplot2, in R. The pick is read from the plot's built scales, and its range is a pair of Dates.
days <- cell.days::rows
days$day <- as.Date(days$day)
#' @export
ggplot_days <- typerion::chart(
  ggplot(days, aes(day, high)) + geom_line(linewidth = 0.3) + labs(x = "Day", y = "High (°C)"),
  alt = "Seattle's daily high through 2025, drawn with ggplot2", pick = "x", label = "Days, ggplot2",
  width = 7, height = 2.2
)
```

<!-- cell across -->
## A pick across languages

The **Days, ggplot2** pick supplies a date range to TypeScript and SQL. Set that chart's start date to
July 1 and end date to July 31: `pickedDays` below becomes 31, and the query groups those days by weather kind.

TypeScript reads this R export as a `Pick<Date>` and filters with `contains`. SQL reads the same
range after `between`. Other charts' date picks are independent and do not change these results.

```ts {#warmest read="code output"}
import {rows} from 'cell:days';
import {ggplot_days} from 'cell:ggplot';

// The R chart's pick, typed as a Pick<Date>, with the same contains as one made in TypeScript.
const picked = rows.filter(({day}) => ggplot_days.contains(new Date(day)));
export const pickedDays = picked.length;
export const warmest = picked.reduce((best, row) => (row.high > best.high ? row : best), picked[0] ?? rows[0]);
```

```sql {#between columns="kind:text days:number rain:number" read="code output"}
-- The same pick, read by SQL: after between, its first and last days.
select kind, count(*) as days, round(sum(rain), 1) as rain
from cell.days
where cast(day as date) between $cell.ggplot.ggplot_days
group by kind
order by days desc
```

<!-- cell categories -->
## Categories

On a category axis, `pick: 'x'` selects categories. Click a bar or drag across several, or use the
controls under the chart. Choose **clear** to show its days in the table below.
With nothing selected, the table includes every kind.

```ts {#kinds read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const KINDS = ['clear', 'cloudy', 'wet', 'snow'] as const;
const counts = KINDS.map(kind => ({kind, days: rows.filter(row => row.kind === kind).length}));

// The days of each kind. A click on a bar picks its kind, typed as the data cell's kinds.
export const kindPick = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's days of 2025 by kind",
    height: 140,
    data: {values: counts},
    mark: 'bar',
    encoding: {
      x: {field: 'kind', type: 'nominal', sort: null, title: 'Kind'},
      y: {field: 'days', type: 'quantitative', title: 'Days'}
    }
  },
  {pick: 'x', label: 'Kinds'}
);
```

```ts {#kind-days read="code output"}
import {table} from 'typerion:view';
import {rows} from 'cell:days';
import {kindPick} from 'cell:kinds';

// The days of the picked kinds, filtered by the pick in one call.
const pick = kindPick.get();
table(rows.filter(({kind}) => pick.contains(kind)));
```

<!-- cell series -->
## Series

Use `pick: 'color'` to select series by name. Each chart plots daily rain against the high, with a
series for each kind of day. The controls under each chart select its series.

In Vega-Lite, Matplotlib and ggplot2, clicking a legend entry also selects a series.
Plotly's legend hides a series instead, so use its controls below the chart to make a pick.
Choose **wet** under **Kinds, ggplot2** and the query below returns only that kind.

```ts {#series-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaSeries = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's rain against its high, each day of 2025 by kind, drawn with Vega-Lite",
    height: 180,
    data: {values: rows.map(({high, rain, kind}) => ({high, rain, kind}))},
    mark: {type: 'point', size: 12},
    encoding: {
      x: {field: 'high', type: 'quantitative', title: 'High (°C)'},
      y: {field: 'rain', type: 'quantitative', title: 'Rain (mm)'},
      color: {field: 'kind', type: 'nominal', title: 'Kind', sort: ['clear', 'cloudy', 'wet', 'snow']}
    }
  },
  {pick: 'color', label: 'Kinds, Vega-Lite'}
);
```

```python {#series-matplotlib read="code output"}
import matplotlib.pyplot as plt
from typerion.view import chart
from cell.days import rows

figure, axes = plt.subplots(figsize=(7, 2.6))
for kind in ['clear', 'cloudy', 'wet', 'snow']:
    days = [row for row in rows if row['kind'] == kind]
    axes.scatter([row['high'] for row in days], [row['rain'] for row in days], s=6, label=kind)
axes.set_xlabel('High (°C)')
axes.set_ylabel('Rain (mm)')
axes.legend(title='Kind')
figure.tight_layout()
matplotlib_series = chart(figure, alt="Seattle's rain against its high, each day of 2025 by kind, drawn with Matplotlib", pick='color', label='Kinds, Matplotlib')

__all__ = ['matplotlib_series']
```

```python {#series-plotly read="code output"}
import pandas as pd
import plotly.express as px
from typerion.view import chart
from cell.days import rows

frame = pd.DataFrame(rows)
plotly_series = chart(
    px.scatter(frame, x='high', y='rain', color='kind', category_orders={'kind': ['clear', 'cloudy', 'wet', 'snow']},
               labels={'high': 'High (°C)', 'rain': 'Rain (mm)', 'kind': 'Kind'},
               title="Seattle's rain against its high, each day of 2025 by kind"),
    pick='color', label='Kinds, Plotly')

__all__ = ['plotly_series']
```

```r {#series-ggplot shares=ggplot_series:import('typerion:view').Pick<string> read="code output"}
library(ggplot2)

days <- cell.days::rows
days$kind <- factor(days$kind, levels = c("clear", "cloudy", "wet", "snow"))
#' @export
ggplot_series <- typerion::chart(
  ggplot(days, aes(high, rain, colour = kind)) + geom_point(size = 0.8) +
    labs(x = "High (°C)", y = "Rain (mm)", colour = "Kind"),
  alt = "Seattle's rain against its high, each day of 2025 by kind, drawn with ggplot2", pick = "color",
  label = "Kinds, ggplot2", width = 7, height = 2.6
)
```

```sql {#picked-series columns="kind:text days:number rain:number" read="code output"}
-- A pick of series is its picked names after `in`: every kind until a reader picks.
select kind, count(*) as days, round(sum(rain), 1) as rain
from cell.days
where kind in $cell.series_ggplot.ggplot_series
group by kind
order by days desc
```

<!-- cell one-day -->
## One mark

Use `pick: 'point'` to select one mark and read its `row`. Until a reader picks, there is no row.
Click or tap a mark, or navigate with the arrow keys and press Enter. Select it again to clear it.

Open **Show data** on the Vega-Lite chart and select a day's row: `picked` below shows its date
and rain. The Python example picks a month's rain, while the R example picks a month's mean high
and passes that month's date to SQL.

```ts {#rain read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

// Vega-Lite, in TypeScript: each day's rain. The pick is the day's row, typed by the spec's data.
export const rainyDay = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's rain each day of 2025, drawn with Vega-Lite",
    height: 140,
    data: {values: rows.map(({day, rain}) => ({day, rain}))},
    mark: {type: 'point', size: 14},
    encoding: {
      x: {field: 'day', type: 'temporal', title: 'Day'},
      y: {field: 'rain', type: 'quantitative', title: 'Rain (mm)'}
    }
  },
  {pick: 'point', label: 'Day, Vega-Lite'}
);
```

```ts {#rainy read="code output"}
import {rainyDay} from 'cell:rain';

// The picked day's row, or none until a reader picks.
const {row} = rainyDay.get();
export const picked = row === undefined ? 'No day picked' : `${row.day}: ${row.rain} mm`;
```

```python {#months read="code output"}
import matplotlib.pyplot as plt
from typerion.view import chart
from cell.days import rows

# Matplotlib, in Python: each month's rain. The pick is the bar's row, named by the axes.
MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
totals = [round(sum(row['rain'] for row in rows if int(row['day'][5:7]) == month), 1) for month in range(1, 13)]
figure, axes = plt.subplots(figsize=(7, 2.2))
axes.bar(MONTHS, totals)
axes.set_xlabel('Month')
axes.set_ylabel('Rain (mm)')
figure.tight_layout()
month_pick = chart(figure, alt="Seattle's rain each month of 2025, drawn with Matplotlib", pick='point', label='Month, Matplotlib')
picked_month = month_pick.row

__all__ = ['month_pick', 'picked_month']
```

```r {#warm shares="" read="code output"}
library(ggplot2)

# ggplot2, in R: each month's mean high. The pick's x is the month's first day, a Date.
days <- cell.days::rows
days$month <- as.Date(paste0(substr(days$day, 1, 7), "-01"))
months <- aggregate(high ~ month, data = days, FUN = mean)
#' @export
warm_month <- typerion::chart(
  ggplot(months, aes(month, high)) + geom_point() + labs(x = "Month", y = "Mean high (°C)"),
  alt = "Seattle's mean high each month of 2025, drawn with ggplot2", pick = "point", label = "Month, ggplot2",
  width = 7, height = 2.2
)
```

```sql {#that-month columns="" read="code output"}
-- The R chart's pick, read by SQL: after =, the picked month's first day. No row until a pick.
select kind, count(*) as days
from cell.days
where date_trunc('month', cast(day as date)) = $cell.warm.warm_month
group by kind
order by days desc
```

<!-- cell zooming -->
## Zoom and pan

A chart zooms when its author asks, in the library's own way: Vega-Lite's `bind: 'scales'`, Altair's
`.interactive()`, or `zoom=True` for a Matplotlib figure, which Python draws again at the new limits.
With a mouse, hold Ctrl or ⌘ and scroll to zoom, and drag to pan. On a phone, pinch with two fingers,
and one finger still scrolls the page. The keyboard zooms with + and −, and 0 goes back.

```ts {#scatter read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

// Each day's rain against its high. The param bound to the scales asks for zoom and pan.
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: "Seattle's rain against its high, each day of 2025, drawn with Vega-Lite",
  height: 200,
  data: {values: rows.map(({day, high, rain}) => ({day, high, rain}))},
  params: [{name: 'view', select: 'interval', bind: 'scales'}],
  mark: {type: 'point', size: 14, opacity: 0.6},
  encoding: {
    x: {field: 'high', type: 'quantitative', title: 'High (°C)'},
    y: {field: 'rain', type: 'quantitative', title: 'Rain (mm)'},
    tooltip: [{field: 'day', type: 'temporal', title: 'Day'}, {field: 'high', title: 'High (°C)'}, {field: 'rain', title: 'Rain (mm)'}]
  }
});
```

```python {#interactive read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

# The same, in Altair, whose .interactive() asks for zoom and pan.
chart(alt.Chart(alt.Data(values=rows)).mark_point(size=14, opacity=0.6).encode(
    x=alt.X('high:Q', title='High (°C)'),
    y=alt.Y('rain:Q', title='Rain (mm)'),
    tooltip=[alt.Tooltip('day:T', title='Day'), alt.Tooltip('high:Q', title='High (°C)'), alt.Tooltip('rain:Q', title='Rain (mm)')],
).properties(description="Seattle's rain against its high, each day of 2025, drawn with Altair", height=200, width='container').interactive())
```

```python {#zoom-matplotlib read="code output"}
import matplotlib.pyplot as plt
from typerion.view import chart
from cell.days import rows

# The same, in Matplotlib, with zoom=True. Python draws the figure again as the reader zooms.
figure, axes = plt.subplots(figsize=(7, 2.8))
axes.scatter([row['high'] for row in rows], [row['rain'] for row in rows], s=8, alpha=0.6)
axes.set_xlabel('High (°C)')
axes.set_ylabel('Rain (mm)')
figure.tight_layout()
chart(figure, alt="Seattle's rain against its high, each day of 2025, drawn with Matplotlib", zoom=True)
```

<!-- cell way-out -->
## A custom 3D view

A browser-compatible npm package can draw in a TypeScript view without using `chart`.
Here Python turns the weather into 3D coordinates, and three.js draws them.
Move **Turn** to rotate the scene.

```python {#cloud read="code output"}
from cell.days import rows

# Each day of the year as a point in a unit cube: its day along, its high up, its rain across.
highs = [row['high'] for row in rows]
rains = [row['rain'] for row in rows]
low, high = min(highs), max(highs)
wettest = max(rains) or 1

points = [
    {
        'x': index / (len(rows) - 1) * 2 - 1,
        'y': (row['high'] - low) / (high - low) * 2 - 1,
        'z': row['rain'] / wettest * 2 - 1,
    }
    for index, row in enumerate(rows)
]

__all__ = ['points']
```

```ts {#scene read="code output"}
import * as THREE from 'three';
import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
import {caption, size, theme, view} from 'typerion:view';
import {points} from 'cell:cloud';

const FIELD_OF_VIEW = 40;
// Every point lies in the box, from -1 to 1 on each axis, so the sphere through its corners holds all.
const RADIUS = Math.sqrt(3);
// How far above the box the camera looks down from.
const TILT = THREE.MathUtils.degToRad(17);

// The slider turns the scene, so a finger on it never fights the page's scroll.
export const turn = slider({label: 'Turn', min: 0, max: 360, value: 30, step: 1, unit: '°'});

const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.append(renderer.domElement);
effect(() => () => renderer.dispose());

const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(({x, y, z}) => [x, y, z]), 3));
const material = new THREE.PointsMaterial({size: 0.035});
const cloud = new THREE.Points(geometry, material);
const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 2, 2)), new THREE.LineBasicMaterial({transparent: true, opacity: 0.25}));
const scene = new THREE.Scene().add(cloud, box);
const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 16 / 9, 0.1, 100);

// The points and the box take an ink, read off the view, each time the theme flips.
view.dataset.ink = 'blue';
effect(() => {
  theme.get();
  const ink = getComputedStyle(view).color;
  material.color.set(ink);
  box.material.color.set(ink);
  const {width, height} = size.get();
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  // Far enough back that the sphere fits the narrower field of view, at any turn and any shape.
  const half = THREE.MathUtils.degToRad(FIELD_OF_VIEW) / 2;
  const narrower = Math.min(half, Math.atan(Math.tan(half) * camera.aspect));
  const angle = THREE.MathUtils.degToRad(turn.get());
  camera.position.setFromSphericalCoords(RADIUS / Math.sin(narrower), Math.PI / 2 - TILT, angle);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
});

caption('three.js, fed by a Python cell: each day of 2025, its day along, its high up and its rain across.');
```

```html {for=scene}
<div data-view></div>
```

```css {for=scene}
div {
  aspect-ratio: 16 / 9;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
```

<!-- cell plotly -->
## Plotly's own extras

Plotly supports picking several marks with `pick='points'`. Use its lasso or select rows under
**Show data**: the table below shows the chosen days with their weather.
The `hover_data=['day']` option keeps each day's identifier in the picked row so Python can join it back to the table.

The next example uses Plotly's 3D chart. Drag it to rotate the view.

```python {#lasso read="code output"}
import pandas as pd
import plotly.express as px
from typerion.view import chart
from cell.days import rows

# Plotly Express, in Python. pick='points' gives the days a lasso or box takes, as rows, and hover_data
# puts each one's day in its row, which joins it back to the data.
frame = pd.DataFrame(rows)
lassoed = chart(
    px.scatter(frame, x='high', y='rain', color='kind', hover_data=['day'],
               labels={'high': 'High (°C)', 'rain': 'Rain (mm)', 'kind': 'Kind'}),
    alt="Seattle's rain against its high, each day of 2025, drawn with Plotly", pick='points', label='Days, Plotly')
# The lassoed days, joined back to the data by their day.
lassoed_days = frame[frame['day'].isin([row['day'] for row in lassoed.rows])].to_dict('records')

__all__ = ['lassoed_days']
```

```python {#lassoed read="code output"}
from typerion.view import table
from cell.lasso import lassoed_days

# The days the lasso took, with all of their data.
table(lassoed_days)
```

```python {#scatter-3d read="code output"}
import plotly.graph_objects as go
from typerion.view import chart
from cell.days import rows

# Plotly's 3D, in Python: each day's high and rain, along the year. Drag to turn it, or use two
# fingers on a phone.
figure = go.Figure(go.Scatter3d(
    x=[row['day'] for row in rows], y=[row['high'] for row in rows], z=[row['rain'] for row in rows],
    mode='markers', marker={'size': 2},
))
figure.update_layout(scene={
    'xaxis': {'title': {'text': 'Day'}},
    'yaxis': {'title': {'text': 'High (°C)'}},
    'zaxis': {'title': {'text': 'Rain (mm)'}},
})
chart(figure, alt="Seattle's 2025 in 3D, each day's high and rain along the year, drawn with Plotly")
```

<!-- cell plotly-r -->
## Plotly in R

R's `ggplotly()` converts a ggplot into a Plotly chart with hover details and a pick.
Here `dynamicTicks = TRUE` preserves the date axis as the chart zooms, so `pick = "x"` returns a date range.

```r {#ggplotly shares="" read="code output"}
library(ggplot2)
library(plotly)

# A ggplot, made a Plotly chart by ggplotly. dynamicTicks keeps the days as Dates, so the pick reads a
# range of them, and the axis labels its days again as the chart zooms.
days <- cell.days::rows
days$day <- as.Date(days$day)
plotly_days <- typerion::chart(
  ggplotly(ggplot(days, aes(day, high)) + geom_line(linewidth = 0.3) + labs(x = "Day", y = "High (°C)"),
    dynamicTicks = TRUE),
  alt = "Seattle's daily high through 2025, drawn with ggplot2 and ggplotly", pick = "x", label = "Days, ggplotly"
)
```

```bibtex {.references}
@misc{openMeteo,
  author = {{Open-Meteo}},
  title = {Historical Weather API},
  year = {2026},
  url = {https://open-meteo.com/en/docs/historical-weather-api},
  licence = {CC BY 4.0}
}
```

```toml {.lock}
[npm]
three = "0.186.1"

[pypi]
plotly = {version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3"}

[resolved.pypi]
narwhals = {version = "2.18.1", sha256 = "1cc4f6985e9d93cd427ea20ff8248d0b6ef9ba385971162462bfb2666aea737f"}
packaging = {version = "26.1", sha256 = "565acbbea54da30348b6d68b6a54373e6f777987db9f1db6966b4b3a5060d303"}
plotly = {version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3", root = true, closure_sha256 = "5f5e5e216852d457db7af053d318f40420eac0082246cca599a6171cf2921bfd"}
```
