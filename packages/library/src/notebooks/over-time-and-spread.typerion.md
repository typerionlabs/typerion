---
typerion: 1
title: "Over time and spread"
summary: "Choose charts for change over time, the spread of daily highs and relationships between measurements."
preview: "calendar-vega"
---

<!-- cell intro -->
Choose a chart to show change over time, a distribution or a relationship between measurements.
These examples assume you can draw a chart and use a pick, as covered in [Charts](/examples/charts).
Drag across the first line chart to pick a date range.

The main examples use Vega-Lite in TypeScript, Altair in Python and ggplot2 in R.
The contour and hexbin examples also use Observable Plot and Matplotlib.
Each passes a library's chart to `chart`.
Picks here are independent. They do not filter the other charts.
A range or category pick includes all values until you restrict it.
A `points` pick starts with no rows.
Open **Show data** to inspect a chart's rows and pick values.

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

<!-- cell change-over-time -->
## Change over time

Use a line to follow daily highs, an area to show accumulated precipitation, or a calendar to compare dates by color.

<!-- cell lines -->
### Line

A line joins daily highs in date order, making seasonal changes and short fluctuations visible.
Map `day` to the horizontal axis and `high` to the vertical axis.
Use `pick: 'x'` in TypeScript, `pick='x'` in Python or `pick = "x"` in R.
Drag horizontally to pick a date range, or set dates with **Calendar** below the chart.

```ts {#line-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaLine = chart(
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

```python {#line-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'day': row['day'], 'high': row['high']} for row in rows]
altair_line = chart(alt.Chart(alt.Data(values=values)).mark_line(strokeWidth=1).encode(
    x=alt.X('day:T', title='Day'),
    y=alt.Y('high:Q', title='High (°C)'),
).properties(description="Seattle's daily high through 2025, drawn with Altair", height=160, width='container'),
    pick='x', label='Days, Altair')

__all__ = ['altair_line']
```

```r {#line-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$day <- as.Date(days$day)
ggplot_line <- typerion::chart(
  ggplot(days, aes(day, high)) + geom_line(linewidth = 0.3) + labs(x = "Day", y = "High (°C)"),
  pick = "x", label = "Days, ggplot2"
)
```

<!-- cell areas -->
### Area

The area shows cumulative precipitation from the start of the year.
Flat stretches mark days with no precipitation. Steeper stretches mark faster accumulation.
Vega-Lite and Altair use a windowed sum of `rain`. R uses `cumsum`.
Plot the total against `day`, then drag horizontally to pick a date range.

```ts {#rain-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaRain = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's rain through 2025, added up day by day, drawn with Vega-Lite",
    height: 160,
    data: {values: rows.map(({day, rain}) => ({day, rain}))},
    transform: [{window: [{op: 'sum', field: 'rain', as: 'total'}], sort: [{field: 'day'}]}],
    mark: 'area',
    encoding: {
      x: {field: 'day', type: 'temporal', title: 'Day'},
      y: {field: 'total', type: 'quantitative', title: 'Rain so far (mm)'}
    }
  },
  {pick: 'x', label: 'Days, Vega-Lite'}
);
```

```python {#rain-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'day': row['day'], 'rain': row['rain']} for row in rows]
altair_rain = chart(alt.Chart(alt.Data(values=values)).transform_window(
    total='sum(rain)', sort=[{'field': 'day'}],
).mark_area().encode(
    x=alt.X('day:T', title='Day'),
    y=alt.Y('total:Q', title='Rain so far (mm)'),
).properties(description="Seattle's rain through 2025, added up day by day, drawn with Altair", height=160, width='container'),
    pick='x', label='Days, Altair')

__all__ = ['altair_rain']
```

```r {#rain-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$day <- as.Date(days$day)
days$total <- cumsum(days$rain)
ggplot_rain <- typerion::chart(
  ggplot(days, aes(day, total)) + geom_area() + labs(x = "Day", y = "Rain so far (mm)"),
  pick = "x", label = "Days, ggplot2"
)
```

<!-- cell heatmaps -->
### Calendar heat map

Color shows each day's high, with months as rows and days of the month as columns.
Vega-Lite and Altair extract those date parts in the encoding.
R creates `date` and `month` columns.
With a `points` pick, click or tap dates to add them, then click them again to remove them.
Each picked row describes a day, not a monthly average.

```ts {#calendar-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaCalendar = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's daily highs in 2025, a row for each month, drawn with Vega-Lite",
    data: {values: rows.map(({day, high}) => ({day, high}))},
    mark: 'rect',
    encoding: {
      x: {field: 'day', timeUnit: 'utcdate', type: 'ordinal', title: 'Day'},
      y: {field: 'day', timeUnit: 'utcmonth', type: 'ordinal', title: 'Month'},
      color: {field: 'high', type: 'quantitative', title: 'High (°C)'}
    }
  },
  {pick: 'points', label: 'Days, Vega-Lite'}
);
```

```python {#calendar-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'day': row['day'], 'high': row['high']} for row in rows]
altair_calendar = chart(alt.Chart(alt.Data(values=values)).mark_rect().encode(
    x=alt.X('utcdate(day):O', title='Day'),
    y=alt.Y('utcmonth(day):O', title='Month'),
    color=alt.Color('high:Q', title='High (°C)'),
).properties(description="Seattle's daily highs in 2025, a row for each month, drawn with Altair"),
    pick='points', label='Days, Altair')

__all__ = ['altair_calendar']
```

```r {#calendar-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
dates <- as.Date(days$day)
days$date <- format(dates, "%d")
# Reverse the month levels to place January at the top.
days$month <- factor(month.abb[as.integer(format(dates, "%m"))], levels = rev(month.abb))
ggplot_calendar <- typerion::chart(
  ggplot(days, aes(date, month, fill = high)) + geom_tile() + labs(x = "Day", y = "Month", fill = "High (°C)"),
  alt = "Seattle's daily highs in 2025, a row for each month, drawn with ggplot2", pick = "points",
  label = "Days, ggplot2", width = 7, height = 2.3
)
```

<!-- cell distribution -->
## Distribution

These charts summarize how often daily highs fall within a temperature range, without preserving date order.

<!-- cell histograms -->
### Histogram

A histogram counts days in 2 °C bins.
Vega-Lite and Altair set the bin's `step`. ggplot2 sets `binwidth`.
Choose **Edit a copy** to open Edit mode, then change the bin width to `4` to compare a coarser grouping.
Click a bar to pick its temperature bin, or drag horizontally to pick a wider range.

```ts {#highs-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaHighs = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "How many of Seattle's days in 2025 reached each high, drawn with Vega-Lite",
    height: 160,
    data: {values: rows.map(({high}) => ({high}))},
    mark: 'bar',
    encoding: {
      x: {field: 'high', bin: {step: 2}, title: 'High (°C)'},
      y: {aggregate: 'count', title: 'Days'}
    }
  },
  {pick: 'x', label: 'Highs, Vega-Lite'}
);
```

```python {#highs-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'high': row['high']} for row in rows]
altair_highs = chart(alt.Chart(alt.Data(values=values)).mark_bar().encode(
    x=alt.X('high:Q', bin=alt.Bin(step=2), title='High (°C)'),
    y=alt.Y('count():Q', title='Days'),
).properties(description="How many of Seattle's days in 2025 reached each high, drawn with Altair", height=160, width='container'),
    pick='x', label='Highs, Altair')

__all__ = ['altair_highs']
```

```r {#highs-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
ggplot_highs <- typerion::chart(
  ggplot(days, aes(high)) + geom_histogram(binwidth = 2, boundary = 0, closed = "left") + labs(x = "High (°C)", y = "Days"),
  alt = "How many of Seattle's days in 2025 reached each high, drawn with ggplot2", pick = "x",
  label = "Highs, ggplot2", width = 7, height = 2.4
)
```

<!-- cell boxes -->
### Box plot

A box plot compares daily highs by weather kind.
The box holds the middle half of the highs, and its line marks the median.
Here the whiskers reach the minimum and maximum, set by `extent: 'min-max'` or `coef = Inf`.
Click a box to pick its kind, or drag horizontally across boxes to pick several kinds.

```ts {#kinds-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaKinds = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "The highs of each kind of Seattle day in 2025, drawn with Vega-Lite",
    height: 180,
    data: {values: rows.map(({kind, high}) => ({kind, high}))},
    mark: {type: 'boxplot', extent: 'min-max'},
    encoding: {
      x: {field: 'kind', type: 'nominal', title: 'Kind'},
      y: {field: 'high', type: 'quantitative', title: 'High (°C)'}
    }
  },
  {pick: 'x', label: 'Kinds, Vega-Lite'}
);
```

```python {#kinds-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'kind': row['kind'], 'high': row['high']} for row in rows]
altair_kinds = chart(alt.Chart(alt.Data(values=values)).mark_boxplot(extent='min-max').encode(
    x=alt.X('kind:N', title='Kind'),
    y=alt.Y('high:Q', title='High (°C)'),
).properties(description="The highs of each kind of Seattle day in 2025, drawn with Altair", height=180, width='container'),
    pick='x', label='Kinds, Altair')

__all__ = ['altair_kinds']
```

```r {#kinds-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
ggplot_kinds <- typerion::chart(
  ggplot(days, aes(kind, high)) + geom_boxplot(coef = Inf) + labs(x = "Kind", y = "High (°C)"),
  alt = "The highs of each kind of Seattle day in 2025, drawn with ggplot2", pick = "x",
  label = "Kinds, ggplot2", width = 7, height = 1.8
)
```

<!-- cell violins -->
### Violin

A violin shows the estimated distribution of daily highs within each weather kind.
Wider parts mark temperature ranges with greater estimated density.
Width does not compare the total number of days across kinds.
Vega-Lite and Altair calculate density by `kind`. ggplot2 uses `geom_violin`.
Use a legend entry or a checkbox below the chart to pick kinds with the `color` pick.

```ts {#violins-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaViolins = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "The highs of each kind of Seattle day in 2025, as violins, drawn with Vega-Lite",
    width: 90,
    height: 180,
    data: {values: rows.map(({kind, high}) => ({kind, high}))},
    transform: [{density: 'high', groupby: ['kind'], as: ['high', 'density']}],
    mark: {type: 'area', orient: 'horizontal'},
    encoding: {
      x: {field: 'density', type: 'quantitative', stack: 'center', impute: null, title: null, axis: null},
      y: {field: 'high', type: 'quantitative', title: 'High (°C)'},
      color: {field: 'kind', type: 'nominal', title: 'Kind'},
      column: {field: 'kind', type: 'nominal', title: null, header: {labelOrient: 'bottom'}, spacing: 0}
    }
  },
  {pick: 'color', label: 'Kinds, Vega-Lite'}
);
```

```python {#violins-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'kind': row['kind'], 'high': row['high']} for row in rows]
altair_violins = chart(alt.Chart(alt.Data(values=values)).transform_density(
    'high', groupby=['kind'], as_=['high', 'density'],
).mark_area(orient='horizontal').encode(
    x=alt.X('density:Q', stack='center', impute=None, title=None, axis=None),
    y=alt.Y('high:Q', title='High (°C)'),
    color=alt.Color('kind:N', title='Kind'),
    column=alt.Column('kind:N', title=None, header=alt.Header(labelOrient='bottom'), spacing=0),
).properties(description="The highs of each kind of Seattle day in 2025, as violins, drawn with Altair", width=90, height=180),
    pick='color', label='Kinds, Altair')

__all__ = ['altair_violins']
```

```r {#violins-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
ggplot_violins <- typerion::chart(
  ggplot(days, aes(kind, high, fill = kind)) + geom_violin() + labs(x = "Kind", y = "High (°C)", fill = "Kind"),
  pick = "color", label = "Kinds, ggplot2"
)
```

<!-- cell densities -->
### Density

A density curve smooths the distribution of all daily highs.
Its vertical axis measures estimated density, unlike a histogram's count of days per bin.
Vega-Lite and Altair use a `density` transform. ggplot2 uses `geom_density`.
Drag horizontally to pick a temperature range.

```ts {#density-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaDensity = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "How Seattle's highs spread through 2025, drawn with Vega-Lite",
    height: 160,
    data: {values: rows.map(({high}) => ({high}))},
    transform: [{density: 'high', as: ['high', 'density']}],
    mark: 'area',
    encoding: {
      x: {field: 'high', type: 'quantitative', title: 'High (°C)'},
      y: {field: 'density', type: 'quantitative', title: 'Density'}
    }
  },
  {pick: 'x', label: 'Highs, Vega-Lite'}
);
```

```python {#density-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'high': row['high']} for row in rows]
altair_density = chart(alt.Chart(alt.Data(values=values)).transform_density(
    'high', as_=['high', 'density'],
).mark_area().encode(
    x=alt.X('high:Q', title='High (°C)'),
    y=alt.Y('density:Q', title='Density'),
).properties(description="How Seattle's highs spread through 2025, drawn with Altair", height=160, width='container'),
    pick='x', label='Highs, Altair')

__all__ = ['altair_density']
```

```r {#density-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
ggplot_density <- typerion::chart(
  ggplot(days, aes(high)) + geom_density() + labs(x = "High (°C)", y = "Density"),
  pick = "x", label = "Highs, ggplot2"
)
```

<!-- cell correlation -->
## Relationships

Use a scatter plot to compare two measurements for each day.
Contours and hexbins summarize where days cluster by time of year and temperature.
These charts describe patterns. They do not calculate a correlation or establish a cause.

<!-- cell scatters -->
### Scatter plot

Each point places one day's precipitation against its daily high.
Map `high` to the horizontal axis and `rain` to the vertical axis.
With `pick: 'xy'`, drag a rectangle to pick a range on each axis.

```ts {#scatter-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

export const vegaScatter = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Each Seattle day's rain against its high in 2025, drawn with Vega-Lite",
    height: 180,
    data: {values: rows.map(({day, high, rain}) => ({day, high, rain}))},
    mark: {type: 'point', size: 12},
    encoding: {
      x: {field: 'high', type: 'quantitative', title: 'High (°C)'},
      y: {field: 'rain', type: 'quantitative', title: 'Rain (mm)'}
    }
  },
  {pick: 'xy', label: 'Days, Vega-Lite'}
);
```

```python {#scatter-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

values = [{'high': row['high'], 'rain': row['rain']} for row in rows]
altair_scatter = chart(alt.Chart(alt.Data(values=values)).mark_point(size=12).encode(
    x=alt.X('high:Q', title='High (°C)'),
    y=alt.Y('rain:Q', title='Rain (mm)'),
).properties(description="Each Seattle day's rain against its high in 2025, drawn with Altair", height=180, width='container'),
    pick='xy', label='Days, Altair')

__all__ = ['altair_scatter']
```

```r {#scatter-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
ggplot_scatter <- typerion::chart(
  ggplot(days, aes(high, rain)) + geom_point(size = 0.8) + labs(x = "High (°C)", y = "Rain (mm)"),
  pick = "xy", label = "Days, ggplot2"
)
```

<!-- cell contours -->
### Contours

Contours trace equal levels of a surface.
The first Observable Plot chart, Matplotlib and ggplot2 count days in a 12-by-10 grid, then draw contours from those counts.
Their bin boundaries and contour levels differ, so compare the overall pattern rather than individual boundaries.

The second Observable Plot chart estimates a smooth two-dimensional density directly from the days.
Its color scale measures density, not days per grid cell.
All four charts place day of year horizontally and daily high vertically.
Drag a rectangle to pick ranges on both axes with the `xy` pick.

```ts {#contour-plot read="code output"}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const DAY_MS = 86_400_000;
const yearDay = (day: string): number => (Date.parse(day) - Date.parse('2025-01-01')) / DAY_MS + 1;

// Count days in a grid before interpolating the contour surface.
const [days, highs] = [rows.map(({day}) => yearDay(day)), rows.map(({high}) => high)];
const cell = (value: number, low: number, high: number, count: number): number =>
  Math.min(count - 1, Math.floor(((value - low) / (high - low)) * count));
const [dayLow, dayHigh, highLow, highHigh] = [Math.min(...days), Math.max(...days), Math.min(...highs), Math.max(...highs)];
const grid = Array.from({length: 12 * 10}, (_, at) => ({
  day: dayLow + ((at % 12) + 0.5) * ((dayHigh - dayLow) / 12),
  high: highLow + (Math.floor(at / 12) + 0.5) * ((highHigh - highLow) / 10),
  days: rows.filter((_, row) => cell(days[row] ?? 0, dayLow, dayHigh, 12) === at % 12 && cell(highs[row] ?? 0, highLow, highHigh, 10) === Math.floor(at / 12)).length
}));

export const plotContour = chart(
  Plot.plot({
    ariaLabel: "How many of Seattle's days in 2025 reached each high at each time of year, drawn with Observable Plot",
    height: 220,
    x: {label: 'Day of the year'},
    y: {label: 'High (°C)'},
    color: {label: 'Days'},
    marks: [Plot.contour(grid, {x: 'day', y: 'high', fill: 'days', thresholds: [0, 5, 10, 15, 20, 25], interpolate: 'barycentric'})]
  }),
  {pick: 'xy', label: 'Days and highs, Plot'}
);
```

```ts {#density-plot read="code output"}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const DAY_MS = 86_400_000;
const yearDay = (day: string): number => (Date.parse(day) - Date.parse('2025-01-01')) / DAY_MS + 1;

// Estimate density directly from the observations rather than from grid counts.
export const plotDensity = chart(
  Plot.plot({
    ariaLabel: "Estimated density of Seattle's 2025 days by day of year and daily high, drawn with Observable Plot",
    height: 220,
    x: {label: 'Day of the year'},
    y: {label: 'High (°C)'},
    color: {label: 'Density'},
    marks: [Plot.density(rows, {x: ({day}) => yearDay(day), y: 'high', stroke: 'density'})]
  }),
  {pick: 'xy', label: 'Density, Plot'}
);
```

```python {#contour-matplotlib read="code output"}
from datetime import date
import matplotlib.pyplot as plt
import numpy as np
from typerion.view import chart
from cell.days import rows

year_days = [date.fromisoformat(row['day']).timetuple().tm_yday for row in rows]
highs = [row['high'] for row in rows]
counts, day_edges, high_edges = np.histogram2d(year_days, highs, bins=(12, 10))
figure, axes = plt.subplots(figsize=(7, 2.6))
filled = axes.contourf((day_edges[:-1] + day_edges[1:]) / 2, (high_edges[:-1] + high_edges[1:]) / 2, counts.T, levels=5)
figure.colorbar(filled, label='Days')
axes.set_xlabel('Day of the year')
axes.set_ylabel('High (°C)')
figure.tight_layout()
matplotlib_contour = chart(figure, pick='xy', label='Days and highs, Matplotlib')

__all__ = ['matplotlib_contour']
```

```r {#contour-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
year_day <- as.integer(format(as.Date(days$day), "%j"))
# Count days in a grid before interpolating the contour surface.
day_cut <- cut(year_day, 12)
high_cut <- cut(days$high, 10)
counts <- as.data.frame(table(day_cut, high_cut), responseName = "days")
middle <- function(cuts) sapply(strsplit(gsub("[](]", "", levels(cuts)), ","), function(ends) mean(as.numeric(ends)))
counts$year_day <- middle(day_cut)[counts$day_cut]
counts$high <- middle(high_cut)[counts$high_cut]
ggplot_contour <- typerion::chart(
  ggplot(counts, aes(year_day, high, z = days)) + geom_contour_filled(breaks = seq(0, 25, by = 5)) +
    labs(x = "Day of the year", y = "High (°C)", fill = "Days"),
  pick = "xy", label = "Days and highs, ggplot2"
)
```

<!-- cell hexbins -->
### Hexbin

Each hexagon groups nearby observations by day of year and daily high.
Color shows the number of days in the hexagon.
Observable Plot, Matplotlib and ggplot2 use different bin sizes here, so their boundaries do not match.
In Edit mode, change `binWidth`, `gridsize` or `binwidth` to compare coarse and fine groupings.
Drag a rectangle to pick ranges on both axes.

```ts {#hexbin-plot read="code output"}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const DAY_MS = 86_400_000;
const yearDay = (day: string): number => (Date.parse(day) - Date.parse('2025-01-01')) / DAY_MS + 1;

export const plotHexbin = chart(
  Plot.plot({
    ariaLabel: "Seattle's days in 2025 counted in hexagons by time of year and high, drawn with Observable Plot",
    height: 220,
    x: {label: 'Day of the year'},
    y: {label: 'High (°C)'},
    color: {label: 'Days'},
    marks: [Plot.dot(rows, Plot.hexbin({fill: 'count'}, {x: ({day}) => yearDay(day), y: 'high', binWidth: 24}))]
  }),
  {pick: 'xy', label: 'Days and highs, Plot'}
);
```

```python {#hexbin-matplotlib read="code output"}
from datetime import date
import matplotlib.pyplot as plt
from typerion.view import chart
from cell.days import rows

year_days = [date.fromisoformat(row['day']).timetuple().tm_yday for row in rows]
highs = [row['high'] for row in rows]
figure, axes = plt.subplots(figsize=(7, 2.6))
cells = axes.hexbin(year_days, highs, gridsize=(18, 6), mincnt=1)
figure.colorbar(cells, label='Days')
axes.set_xlabel('Day of the year')
axes.set_ylabel('High (°C)')
figure.tight_layout()
matplotlib_hexbin = chart(figure, pick='xy', label='Days and highs, Matplotlib')

__all__ = ['matplotlib_hexbin']
```

```r {#hexbin-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
year_day <- as.integer(format(as.Date(days$day), "%j"))
ggplot_hexbin <- typerion::chart(
  ggplot(data.frame(year_day, high = days$high), aes(year_day, high)) + geom_hex(binwidth = c(20, 5)) +
    labs(x = "Day of the year", y = "High (°C)", fill = "Days"),
  pick = "xy", label = "Days and highs, ggplot2"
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
[npm]
"@observablehq/plot" = "0.6.19"
```
