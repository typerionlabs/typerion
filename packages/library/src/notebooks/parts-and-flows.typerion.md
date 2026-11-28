---
typerion: 1
title: "Parts and flows"
summary: "Choose charts for shares, nested groups, monthly changes and flows between categories."
---

<!-- cell intro -->
Choose a chart to show shares, nested groups, changes or flows between categories.
These examples assume you can draw a chart and use a pick, as covered in [Charts](/examples/charts).
Click a slice in the first donut to see that weather kind in the SQL table below the three donuts.

The donuts use Vega-Lite in TypeScript, Altair in Python and ggplot2 in R.
Later examples use Observable Plot or Plotly for their specialized chart types.
Each passes a library's chart to `chart`.
Open **Show data** to inspect a chart's rows.
Only the first donut feeds the SQL query. The other picks are independent.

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

<!-- cell part-to-whole -->
## Shares, groups and changes

Donuts and waffles compare shares of the year's days.
Treemaps, sunbursts and trees show nested groups.
A waterfall follows changes in the monthly mean daily high.

<!-- cell pies -->
### Donut

A donut divides the year into shares by weather kind.
Count days in each `kind`, then map that count to slice size and `kind` to color.
With a `points` pick, click or tap slices to add them, then click them again to remove them.

Pick a slice on the Vega-Lite donut to populate the SQL table below the three charts.
The query joins picked `kind` values to the original days.
It reports each picked kind's day count and mean daily high.
With no slices picked, the query returns no rows.

```ts {#slices-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const kinds = ['clear', 'cloudy', 'wet', 'snow'].map(kind => ({
  kind,
  days: rows.filter(row => row.kind === kind).length
}));

export const vegaSlices = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's days of 2025 by kind, drawn with Vega-Lite",
    height: 200,
    data: {values: kinds},
    mark: {type: 'arc', innerRadius: 50},
    encoding: {
      theta: {field: 'days', type: 'quantitative', title: 'Days'},
      color: {field: 'kind', type: 'nominal', title: 'Kind', sort: null}
    }
  },
  {pick: 'points', label: 'Kinds, Vega-Lite'}
);
```

```py {#slices-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.days import rows

kinds = ['clear', 'cloudy', 'wet', 'snow']
values = [{'kind': kind, 'days': sum(row['kind'] == kind for row in rows)} for kind in kinds]
altair_slices = chart(alt.Chart(alt.Data(values=values)).mark_arc(innerRadius=50).encode(
    theta=alt.Theta('days:Q', title='Days'),
    color=alt.Color('kind:N', title='Kind', sort=None),
).properties(description="Seattle's days of 2025 by kind, drawn with Altair", height=200),
    pick='points', label='Kinds, Altair')

__all__ = ['altair_slices']
```

```r {#slices-ggplot shares="ggplot_slices:import('typerion:view').PointsPick<{Days:number;Kind:string}>" read="code output"}
library(ggplot2)

days <- cell.days::rows
kinds <- as.data.frame(table(kind = factor(days$kind, levels = c("clear", "cloudy", "wet", "snow"))), responseName = "days")
#' @export
ggplot_slices <- typerion::chart(
  ggplot(kinds, aes(x = 2, y = days, fill = kind)) + geom_col(width = 1) + coord_polar(theta = "y") +
    xlim(c(0.8, 2.5)) + labs(y = "Days", fill = "Kind") + theme_void(),
  alt = "Seattle's days of 2025 by kind, drawn with ggplot2", pick = "points", label = "Kinds, ggplot2",
  width = 7, height = 2.8
)
```

```sql {#picked-kinds columns="kind:text days:number average_high:number" read="code output"}
-- Join picked kinds to daily rows before calculating counts and means.
select d.kind, count(*) as days, round(avg(d.high), 1) as average_high
from cell.days d
join cell.slices_vega.vegaSlices s on s.kind = d.kind
group by d.kind
order by days desc
```

<!-- cell waffles -->
### Waffle

A waffle uses one full square for five days, with partial squares for remainders.
This TypeScript example sets Observable Plot's `waffleY` option to `unit: 5`.
Choose **Edit a copy** to open Edit mode, then set `unit` to `1` for one square per day.
Click a kind's squares to toggle that kind in the `points` pick, which starts empty.

```ts {#waffle-plot read="code output"}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const kinds = ['clear', 'cloudy', 'wet', 'snow'];
const counts = kinds.map(kind => ({kind, days: rows.filter(row => row.kind === kind).length}));

export const plotWaffle = chart(
  Plot.plot({
    ariaLabel: "Seattle's days of 2025 by kind, a square for every five days, drawn with Observable Plot",
    height: 220,
    x: {label: 'Kind', domain: kinds},
    y: {label: 'Days'},
    marks: [Plot.waffleY(counts, {x: 'kind', y: 'days', fill: 'kind', unit: 5})]
  }),
  {pick: 'points', label: 'Kinds, Plot'}
);
```

<!-- cell treemaps -->
### Treemap

A treemap nests weather kinds inside seasons, with rectangle area proportional to day count.
Both examples use Plotly.
Python supplies a `path` of `Season` and `Kind`. R supplies node `ids`, `parents` and `values`.
Winter combines January, February and December of 2025, rather than one continuous winter.
Click a season's rectangle to zoom into it.
This navigation does not create a pick that another cell can read.

```py {#treemap-plotly read="code output"}
import pandas as pd
import plotly.express as px
from typerion.view import chart
from cell.days import rows

SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter']
frame = pd.DataFrame({'Season': [SEASONS[int(row['day'][5:7]) - 1] for row in rows], 'Kind': [row['kind'] for row in rows]})
counts = frame.value_counts().reset_index(name='Days')
chart(px.treemap(counts, path=['Season', 'Kind'], values='Days', title="Seattle's days of 2025 by season and kind"))
```

```r {#treemap-r read="code output"}
library(plotly)

days <- cell.days::rows
seasons <- c("Winter", "Winter", "Spring", "Spring", "Spring", "Summer", "Summer", "Summer", "Autumn", "Autumn", "Autumn", "Winter")
days$season <- seasons[as.integer(format(as.Date(days$day), "%m"))]
counts <- aggregate(day ~ season + kind, data = days, FUN = length)
totals <- aggregate(day ~ season, data = counts, FUN = sum)
typerion::chart(layout(plot_ly(
  type = "treemap", branchvalues = "total",
  ids = c(totals$season, paste(counts$season, counts$kind)),
  labels = c(totals$season, counts$kind),
  parents = c(rep("", nrow(totals)), counts$season),
  values = c(totals$day, counts$day)
), title = "Seattle's days of 2025 by season and kind"))
```

<!-- cell sunbursts -->
### Sunburst

A sunburst draws the same seasonal groups in rings, with seasons inside and weather kinds outside.
Python keeps the treemap's `path` and values. R keeps its node IDs and parents.
Click a season to zoom into its ring.
As with the treemap, navigation does not create a pick that another cell can read.

```py {#sunburst-plotly read="code output"}
import pandas as pd
import plotly.express as px
from typerion.view import chart
from cell.days import rows

SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter']
frame = pd.DataFrame({'Season': [SEASONS[int(row['day'][5:7]) - 1] for row in rows], 'Kind': [row['kind'] for row in rows]})
counts = frame.value_counts().reset_index(name='Days')
chart(px.sunburst(counts, path=['Season', 'Kind'], values='Days', title="Seattle's days of 2025 by season and kind"))
```

```r {#sunburst-r read="code output"}
library(plotly)

days <- cell.days::rows
seasons <- c("Winter", "Winter", "Spring", "Spring", "Spring", "Summer", "Summer", "Summer", "Autumn", "Autumn", "Autumn", "Winter")
days$season <- seasons[as.integer(format(as.Date(days$day), "%m"))]
counts <- aggregate(day ~ season + kind, data = days, FUN = length)
totals <- aggregate(day ~ season, data = counts, FUN = sum)
typerion::chart(layout(plot_ly(
  type = "sunburst", branchvalues = "total",
  ids = c(totals$season, paste(counts$season, counts$kind)),
  labels = c(totals$season, counts$kind),
  parents = c(rep("", nrow(totals)), counts$season),
  values = c(totals$day, counts$day)
), title = "Seattle's days of 2025 by season and kind"))
```

<!-- cell trees -->
### Tree

A tree shows the year, seasons and weather kinds as connected nodes.
Leaf labels include day counts, but node size does not encode those counts.
This TypeScript example builds slash-separated paths for Observable Plot's `tree`.
Click a node to toggle it in the `points` pick, which starts empty.

```ts {#tree-plot read="code output"}
import * as Plot from '@observablehq/plot';
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter'];
const seasonOf = (day: string): string => SEASONS[Number(day.slice(5, 7)) - 1] ?? '';
const paths = [...new Set(rows.map(({day, kind}) => `2025/${seasonOf(day)}/${kind}`))].map(path => {
  const [, season, kind] = path.split('/');
  const days = rows.filter(row => seasonOf(row.day) === season && row.kind === kind).length;
  return `${path} (${days})`;
});

export const plotTree = chart(
  Plot.plot({
    ariaLabel: "Seattle's days of 2025 as a tree of seasons and kinds of day, drawn with Observable Plot",
    height: 320,
    axis: null,
    margin: 10,
    marginLeft: 40,
    marginRight: 120,
    marks: [Plot.tree(paths, {path: path => path, title: 'node:name'})]
  }),
  {pick: 'points', label: 'Nodes, Plot'}
);
```

<!-- cell waterfalls -->
### Waterfall

A waterfall starts at January's mean daily high, then shows each month's change from the previous month.
Vega-Lite finds the previous mean with `lag`.
Python supplies an absolute start followed by relative changes.
R calculates each bar's start and end.

Rising bars are orange, falling bars are blue, and January's starting bar is gray.
Read the bar endpoints to compare monthly means.
Click a bar or use the controls below it to pick a month.
With no month picked, the category pick includes every month.

```ts {#waterfall-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const vegaWaterfall = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "The change in Seattle's average high from each month of 2025 to the next, drawn with Vega-Lite",
    height: 180,
    data: {values: rows.map(({day, high}) => ({month: MONTHS[Number(day.slice(5, 7)) - 1], order: Number(day.slice(5, 7)), high}))},
    transform: [
      {aggregate: [{op: 'mean', field: 'high', as: 'average'}], groupby: ['month', 'order']},
      {window: [{op: 'lag', field: 'average', as: 'before'}], sort: [{field: 'order'}]},
      {calculate: 'datum.before === null ? 0 : datum.before', as: 'start'},
      {calculate: 'datum.average - datum.start', as: 'change'},
      {calculate: "datum.before === null ? 'Start' : datum.change >= 0 ? 'Rise' : 'Fall'", as: 'step'}
    ],
    mark: 'bar',
    encoding: {
      x: {field: 'month', type: 'ordinal', sort: MONTHS, title: 'Month'},
      y: {field: 'start', type: 'quantitative', title: 'Average high (°C)'},
      y2: {field: 'average'},
      color: {
        field: 'step',
        type: 'nominal',
        title: 'Step',
        scale: {domain: ['Start', 'Rise', 'Fall'], range: ['#bab0ac', '#f58518', '#4c78a8']}
      },
      tooltip: [
        {field: 'month', title: 'Month'},
        {field: 'average', type: 'quantitative', title: 'Average high (°C)'},
        {field: 'change', type: 'quantitative', title: 'Change'}
      ]
    }
  },
  {pick: 'x', label: 'Months, Vega-Lite'}
);
```

```py {#waterfall-plotly read="code output"}
import plotly.graph_objects as go
from typerion.view import chart
from cell.days import rows

MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
averages = [
    sum(row['high'] for row in rows if int(row['day'][5:7]) == month) / sum(int(row['day'][5:7]) == month for row in rows)
    for month in range(1, 13)
]
changes = [averages[0]] + [after - before for before, after in zip(averages, averages[1:])]
plotly_waterfall = chart(go.Figure(
    go.Waterfall(x=MONTHS, y=changes, measure=['absolute'] + ['relative'] * 11),
    layout={'xaxis': {'title': {'text': 'Month'}}, 'yaxis': {'title': {'text': 'Average high (°C)'}}},
), pick='x', label='Months, Plotly')

__all__ = ['plotly_waterfall']
```

```r {#waterfall-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
days$month <- factor(month.abb[as.integer(format(as.Date(days$day), "%m"))], levels = month.abb)
months <- aggregate(high ~ month, data = days, FUN = mean)
steps <- data.frame(Month = months$month, High = months$high, Change = months$high - c(0, head(months$high, -1)))
steps$Step <- ifelse(seq_len(nrow(steps)) == 1, "Start", ifelse(steps$Change >= 0, "Rise", "Fall"))
ggplot_waterfall <- typerion::chart(
  ggplot(steps, aes(x = Month, ymin = High - Change, ymax = High, fill = Step)) + geom_rect(width = 0.9) +
    scale_fill_manual(values = c(Start = "#bab0ac", Rise = "#f58518", Fall = "#4c78a8")) +
    labs(x = "Month", y = "Average high (°C)"),
  pick = "x", label = "Months, ggplot2"
)
```

<!-- cell flow -->
## Filtering and flows

A funnel shows nested subsets of days.
A Sankey groups the same days two ways and connects seasons to weather kinds.
Neither example represents days moving through a process.

<!-- cell funnels -->
### Funnel

A funnel counts a smaller subset at each step: all days, dry days, dry days above 15 °C,
then clear days within that warm, dry subset.
Here dry means `rain` is zero, and warm means the daily high exceeds 15 °C.
In Edit mode, change `15` to `20` to compare the last two subsets.
Click a step or use the checkboxes below the chart to pick steps.
With no steps picked, the category pick includes every step.

```ts {#funnel-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:days';

const dry = rows.filter(({rain}) => rain === 0);
const warm = dry.filter(({high}) => high > 15);
const steps = [
  {step: 'Every day', days: rows.length},
  {step: 'Dry', days: dry.length},
  {step: 'Dry, above 15 °C', days: warm.length},
  {step: 'Dry, above 15 °C, clear', days: warm.filter(({kind}) => kind === 'clear').length}
];

export const vegaFunnel = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: "Seattle's days of 2025 narrowed to the dry, warm, clear ones, drawn with Vega-Lite",
    height: 160,
    data: {values: steps},
    mark: 'bar',
    encoding: {
      x: {field: 'days', type: 'quantitative', stack: 'center', title: 'Days', axis: null},
      y: {field: 'step', type: 'nominal', sort: null, title: null}
    }
  },
  {pick: 'y', label: 'Steps, Vega-Lite'}
);
```

```py {#funnel-plotly read="code output"}
import pandas as pd
import plotly.express as px
from typerion.view import chart
from cell.days import rows

dry = [row for row in rows if row['rain'] == 0]
warm = [row for row in dry if row['high'] > 15]
steps = pd.DataFrame({
    'Step': ['Every day', 'Dry', 'Dry, above 15 °C', 'Dry, above 15 °C, clear'],
    'Days': [len(rows), len(dry), len(warm), sum(row['kind'] == 'clear' for row in warm)],
})
plotly_funnel = chart(px.funnel(steps, x='Days', y='Step'), pick='y', label='Steps, Plotly')

__all__ = ['plotly_funnel']
```

```r {#funnel-ggplot read="code output"}
library(ggplot2)

days <- cell.days::rows
dry <- days[days$rain == 0, ]
warm <- dry[dry$high > 15, ]
steps <- c("Every day", "Dry", "Dry, above 15 °C", "Dry, above 15 °C, clear")
funnel <- data.frame(Step = factor(steps, levels = rev(steps)),
  Days = c(nrow(days), nrow(dry), nrow(warm), sum(warm$kind == "clear")))
# Center every bar on zero to make the nested counts comparable.
ggplot_funnel <- typerion::chart(
  ggplot(funnel, aes(y = Step, xmin = -Days / 2, xmax = Days / 2)) + geom_rect(height = 0.9) +
    scale_x_continuous(NULL, breaks = NULL) + labs(y = NULL),
  pick = "y", label = "Steps, ggplot2"
)
```

<!-- cell sankeys -->
### Sankey

A Sankey connects seasons to weather kinds, with each band's width proportional to its day count.
The bands show category membership, not movement over time.
Both examples use Plotly's node labels and links.
The `source` and `target` fields are zero-based node indexes, and `value` is the day count.
These charts have no pick that another cell can read.
Hover over a band or open **Show data** to inspect its count.

```py {#sankey-plotly read="code output"}
import plotly.graph_objects as go
from typerion.view import chart
from cell.days import rows

SEASONS = ['Winter', 'Spring', 'Summer', 'Autumn']
KINDS = ['clear', 'cloudy', 'wet', 'snow']
MONTH_SEASONS = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0]
flows = {}
for row in rows:
    key = (MONTH_SEASONS[int(row['day'][5:7]) - 1], KINDS.index(row['kind']))
    flows[key] = flows.get(key, 0) + 1
chart(go.Figure(go.Sankey(
    node={'label': SEASONS + KINDS},
    link={
        'source': [season for season, _ in flows],
        'target': [len(SEASONS) + kind for _, kind in flows],
        'value': list(flows.values()),
    },
)))
```

```r {#sankey-r read="code output"}
library(plotly)

days <- cell.days::rows
seasons <- c("Winter", "Spring", "Summer", "Autumn")
kinds <- c("clear", "cloudy", "wet", "snow")
month_seasons <- c(1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 1)
days$season <- month_seasons[as.integer(format(as.Date(days$day), "%m"))]
flows <- aggregate(day ~ season + kind, data = days, FUN = length)
typerion::chart(plot_ly(
  type = "sankey",
  node = list(label = c(seasons, kinds)),
  link = list(source = flows$season - 1, target = length(seasons) + match(flows$kind, kinds) - 1, value = flows$day)
))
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

[pypi]
plotly = {version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3"}

[resolved.pypi]
narwhals = {version = "2.18.1", sha256 = "1cc4f6985e9d93cd427ea20ff8248d0b6ef9ba385971162462bfb2666aea737f"}
packaging = {version = "26.1", sha256 = "565acbbea54da30348b6d68b6a54373e6f777987db9f1db6966b4b3a5060d303"}
plotly = {version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3", root = true, closure_sha256 = "5f5e5e216852d457db7af053d318f40420eac0082246cca599a6171cf2921bfd"}
```
