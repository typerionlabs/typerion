---
typerion: 1
title: "R imports"
summary: "Connect controls to displays and reuse R values across cells and notebooks."
preview: "entry"
---

<!-- cell intro -->
Every cell here but two is R, running in your browser. Choose **Edit a copy** to change any of it.

## Controls and values

Move **amount** under the code below and the gauge redraws. Turn off **Fill the gauge** to dim it,
or choose another **ink**.

In R a control is its current value: `amount` is a number, and moving the slider runs the cell
again with the new one. Mark a value with `#' @export` so later cells can read it. Typerion's
functions live under `typerion::`, which keeps them apart from base R's own `text` and `table`.
The `data-ink` attributes draw in the theme's colors, so the gauge follows light and dark mode.

```r {#gauge shares="amount:number is_filled:boolean ink:string" read="code output"}
SIZE <- 200
RING_WIDTH <- 18
RADIUS <- SIZE / 2 - RING_WIDTH
# An SVG arc that starts and ends at one point draws nothing, so a full gauge stops just short.
FULLEST <- 0.9999

#' @export
amount <- typerion::slider(min = 0, max = 100, value = 40, step = 1, unit = "%")
#' @export
is_filled <- typerion::toggle(value = TRUE, label = "Fill the gauge")
#' @export
ink <- typerion::choice(options = c("blue", "orange", "green", "red", "violet"), value = "blue")

point <- function(turns) {
  angle <- turns * 2 * pi - pi / 2
  c(SIZE / 2 + RADIUS * cos(angle), SIZE / 2 + RADIUS * sin(angle))
}
share <- min(amount / 100, FULLEST)
start <- point(0)
end <- point(share)

typerion::svg(sprintf(
  '<svg viewBox="0 0 %1$d %1$d" width="240" role="img" aria-label="A gauge at %2$d%%">
  <circle data-ink="grey" cx="%3$g" cy="%3$g" r="%4$g" fill="none" stroke="currentColor"
    stroke-width="%5$d" opacity="0.15" />
  <text data-ink="%6$s" x="%3$g" y="%3$g" text-anchor="middle" dominant-baseline="central"
    font-size="36" fill="currentColor">%2$d%%</text>
  <path data-ink="%6$s" d="M %7$.1f %8$.1f A %4$g %4$g 0 %9$d 1 %10$.1f %11$.1f" fill="none"
    stroke="currentColor" stroke-width="%5$d" stroke-linecap="round" opacity="%12$g" />
</svg>',
  SIZE, as.integer(amount), SIZE / 2, RADIUS, RING_WIDTH, ink, start[1], start[2],
  as.integer(share > 0.5), end[1], end[2], if (is_filled) 1 else 0.2
))
```

<!-- cell clock-control -->
Start **seconds** to sweep the hand. `play` returns the seconds elapsed, and every tick runs this
cell again. For animation that doesn't rerun a cell, draw from a TypeScript callback instead.

```r {#clock shares="" read="code output"}
SECONDS <- 10
SIZE <- 120
HAND <- 44

seconds <- typerion::play(duration = SECONDS, loop = TRUE)

angle <- seconds / SECONDS * 2 * pi - pi / 2
typerion::svg(sprintf(
  '<svg viewBox="0 0 %1$d %1$d" width="120" role="img" aria-label="A clock at %2$.0f seconds">
  <circle data-ink="grey" cx="%3$g" cy="%3$g" r="%4$g" fill="none" stroke="currentColor" stroke-width="2" />
  <line data-ink="grey" x1="%3$g" y1="%3$g" x2="%5$.1f" y2="%6$.1f" stroke="currentColor"
    stroke-width="3" stroke-linecap="round" />
</svg>',
  SIZE, seconds, SIZE / 2, HAND + 8, SIZE / 2 + HAND * cos(angle), SIZE / 2 + HAND * sin(angle)
))
```

<!-- cell button-control -->
Press **Roll the die**. `button` returns how many times it has been pressed, and `set.seed` uses
that count, so the cell can rerun without rerolling. A new press can land on the same face again,
as a real die can.

```r {#dice shares="" read="code output"}
SIZE <- 120
SPACING <- 30
# Where each face's pips sit, as columns and rows from -1 to 1.
PIPS <- list(
  list(c(0, 0)),
  list(c(-1, -1), c(1, 1)),
  list(c(-1, -1), c(0, 0), c(1, 1)),
  list(c(-1, -1), c(1, -1), c(-1, 1), c(1, 1)),
  list(c(-1, -1), c(1, -1), c(0, 0), c(-1, 1), c(1, 1)),
  list(c(-1, -1), c(1, -1), c(-1, 0), c(1, 0), c(-1, 1), c(1, 1))
)

rolls <- typerion::button(label = "Roll the die")

set.seed(rolls)
face <- sample(6, 1)
pips <- vapply(PIPS[[face]], function(pip) {
  sprintf('<circle cx="%g" cy="%g" r="9" fill="currentColor" />', SIZE / 2 + pip[1] * SPACING, SIZE / 2 + pip[2] * SPACING)
}, character(1))

typerion::svg(sprintf(
  '<svg viewBox="0 0 %1$d %1$d" width="120" role="img" aria-label="A die showing %2$d, roll %3$d">
  <rect data-ink="grey" x="4" y="4" width="%4$d" height="%4$d" rx="18" fill="none" stroke="currentColor" stroke-width="3" />
  <g data-ink="blue">%5$s</g>
</svg>',
  SIZE, face, as.integer(rolls), SIZE - 8, paste(pips, collapse = "")
))
```

<!-- cell cell-imports -->
## Import earlier cells

Pick **Today** and **Rest days** to reshape the week the charts below use. Today gets the
slider's amount, each day further away gets it divided by one more power of the golden ratio,
and rest days get zero.

Read an earlier cell's value with `cell.<name>::<export>`, writing any dash in the cell's name as
an underscore. The golden ratio comes from `typerion.constants.math`.

Change an imported vector, list or data frame and the cell that made it keeps its value, as R's
copy-on-modify promises. Environments, R6 objects, `data.table` reference writes and external
pointers have no such protection.

```r {#week shares="today:string week:{day:string;amount:number}[] headline:string" read="code output"}
WEEKDAYS <- c("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

# Seven choices appear as a menu rather than a row of buttons.
#' @export
today <- typerion::choice(options = WEEKDAYS, value = "Wednesday", label = "Today")
# An empty choice means no rest days.
rest_days <- typerion::multiselect(options = WEEKDAYS, value = c("Saturday", "Sunday"), label = "Rest days")

amount <- cell.gauge::amount
phi <- typerion.constants.math::GOLDEN_RATIO

away <- abs(seq_along(WEEKDAYS) - match(today, WEEKDAYS))
#' @export
week <- data.frame(day = WEEKDAYS, amount = ifelse(WEEKDAYS %in% rest_days, 0, round(amount / phi^away)))
#' @export
headline <- if (cell.gauge::is_filled) paste0(amount, "% filled") else "an empty gauge"

# What a cell prints goes to its log.
cat(sprintf("φ is %.6f\n", phi))
```

<!-- cell chart-controls -->
## Controls that change a chart

Plain `barplot` draws one bar for each day of `week`, and `typerion::chart` puts it on the page.
The controls below the chart change it:

- **Amount band** dims the bars outside a range. **Daily goal** moves the dashed line.
- **Title** and **Notes** label the chart, and **Bar color** recolors it.
- **Week of** dates the bars from that week's Monday. **Away** outlines the days in its range.
- **Reminder** adds a date and time under the title, in your time zone.

With `pick = "x"`, the chart is a control too. Click a bar, drag across several, or tick the
**Days** checkboxes, and the picks cell further down shows the days you chose.

```r {#entry shares="band:number[] goal:number title:string notes:string start:Date away:Date[] reminder:Date bar_color:string day_pick:import('typerion:view').Pick<string>" read="code output"}
# The range stays ordered from low to high. Type a bound for an exact value.
#' @export
band <- typerion::slider(min = 0, max = 100, value = c(20, 60), step = 1, unit = "%", label = "Amount band")

#' @export
goal <- typerion::number(value = 20, min = 0, unit = "%", label = "Daily goal")

# Text changes take effect after typing pauses.
#' @export
title <- typerion::text(value = "The week", placeholder = "Name the week", label = "Title")
#' @export
notes <- typerion::text(value = "", lines = 3, placeholder = "A caption for the chart", label = "Notes")

# A calendar day is an R `Date`, not a `POSIXct` timestamp.
#' @export
start <- typerion::date(value = "2026-10-26", label = "Week of")

# The date range includes both endpoints, ordered from start to end.
#' @export
away <- typerion::date(value = c("2026-10-27", "2026-10-28"), label = "Away")

# A local date and time is a `POSIXct` with the reader's time zone.
#' @export
reminder <- typerion::datetime(value = "2026-10-29T09:00", label = "Reminder")

#' @export
bar_color <- typerion::color(value = "#4682b4", label = "Bar color")

week <- cell.week::week
monday <- as.Date(start) - (as.integer(format(as.Date(start), "%u")) - 1)
day_dates <- monday + seq_len(nrow(week)) - 1
dates <- paste(substr(week$day, 1, 3), as.integer(format(day_dates, "%d")))
is_in_band <- week$amount >= band[1] & week$amount <= band[2]
is_away <- day_dates >= as.Date(away[1]) & day_dates <= as.Date(away[2])
# Format the reminder in its local time zone.
when <- paste0(format(reminder, "%a"), " ", as.integer(format(reminder, "%d")), ", ", format(reminder, "%H:%M"))
reached <- sum(week$amount >= goal)
caption <- strsplit(trimws(notes), "\n", fixed = TRUE)[[1]]

fill <- ifelse(is_in_band, bar_color, adjustcolor(bar_color, alpha.f = 0.25))

#' @export
day_pick <- typerion::chart({
  # Reserve space for multiline notes below the day labels.
  par(mar = c(3 + length(caption), 4, 5, 1))
  barplot(
    week$amount,
    names.arg = dates,
    ylab = "Amount (%)",
    ylim = c(0, max(week$amount, goal, 1) * 1.05),
    col = ifelse(is_away, NA, fill),
    border = ifelse(is_away, fill, NA)
  )
  # Qualify the function because `title` is also the control's value.
  graphics::title(main = title, line = 2.6)
  mtext(sprintf("%d of %d days reach the %g%% goal", reached, nrow(week), goal), side = 3, line = 1.3)
  mtext(paste("Reminder", when), side = 3, line = 0.3)
  abline(h = goal, lty = "dashed")
  if (length(caption) > 0) mtext(caption, side = 1, line = 2 + seq_along(caption), adj = 0)
}, pick = "x", label = "Days")
```

<!-- cell date-picks -->
## Pick a date range

This chart keeps a running total through the week. Drag across it, or set the dates below it, to
pick a span. Its axis holds dates, so the pick is a range of dates, where the bar chart's was a
list of day labels. Until you pick, the range covers the whole week.

```r {#running shares=span:import('typerion:view').Pick<Date> read="code output"}
week <- cell.week::week
start <- cell.entry::start
monday <- as.Date(start) - (as.integer(format(as.Date(start), "%u")) - 1)
day_dates <- monday + seq_len(nrow(week)) - 1

#' @export
span <- typerion::chart(
  plot(day_dates, cumsum(week$amount), type = "l", xlab = "Day", ylab = "Running total (%)"),
  alt = "The running total through the week", pick = "x"
)
```

<!-- cell reader-file -->
## Read a file

Choose a text file with **upload** to count its lines. The file stays in your browser.
`typerion::file` returns a path that `readLines` can read, or `NULL` until you choose one.

```r {#upload shares=lines:number read="code output"}
upload <- typerion::file(accept = c(".txt", ".csv", ".md"))

#' @export
lines <- if (is.null(upload)) 0 else length(readLines(upload, warn = FALSE))
```

<!-- cell upload-lines -->
Lines in the file: ${cell.upload.lines}.

<!-- cell table-picks -->
## Pick table rows

Select **Wednesday**, then move **amount**. The row stays selected as its numbers change, because
`key = "day"` ties the selection to the day. With `select = "many"`, `typerion::table` returns the
selected rows as a data frame with the same columns.

The next cell gathers every pick on the page: `picked_days` and `picked_amount` from this table,
`chart_days` from the bar chart and `span_days` from the running total. An empty table pick is no
rows. An empty chart pick is the whole axis.

```r {#table shares="frame:{day:string;amount:number;share:number}[] picked:{day:string;amount:number;share:number}[]" read="code output"}
# Use `typerion::table` because base R's `table()` counts values.
#' @export
frame <- transform(cell.week::week, share = amount / 100)

#' @export
picked <- typerion::table(frame, select = "many", key = "day")
```

```r {#picks shares="picked_days:string[] picked_amount:number chart_days:string[] span_days:string[]" read="code output"}
picked <- cell.table::picked

# The picks are a data frame of the table's own columns, with no rows until the reader picks a day.
#' @export
picked_days <- as.list(picked$day)
#' @export
picked_amount <- sum(picked$amount)

# Category picks contain labels. Time-axis picks contain dates.
#' @export
chart_days <- as.list(cell.entry::day_pick$categories)
#' @export
span_days <- as.list(format(cell.running::span$range))
```

<!-- cell packages -->
## Import a package

`library(glue)` loads glue from webR's browser builds of CRAN packages. This notebook pins no R
package versions.

Here glue writes the gauge's share of a two-liter bottle in cups. Move **amount** and `volume`
changes, here and in the text further down.

```r {#bottle shares=volume:string read="code output"}
library(glue)

CUPS_PER_LITER <- 4.22675
liters <- cell.gauge::amount / 100 * 2
#' @export
volume <- as.character(glue("{format(liters * CUPS_PER_LITER, digits = 2)} cups"))
```

<!-- cell r-objects -->
## Share an R model

R's built-in `cars` data pairs speeds with the distances cars took to stop. The `model` cell fits a
line through it and exports the fit itself. The `predicted` cell imports that fit and predicts
stopping distances at three speeds. Change one in `speeds` to ask about another.

```r {#model shares="fit:R slope:number" read="code output"}
#' @export
fit <- lm(dist ~ speed, data = cars)
#' @export
slope <- round(unname(coef(fit)[["speed"]]), 2)
round(confint(fit), 2)
```

```r {#predicted shares="" read="code output"}
speeds <- data.frame(speed = c(10, 20, 30))
typerion::table(cbind(speeds, round(predict(cell.model::fit, speeds, interval = "confidence"), 1)))
```

<!-- cell language-bridge -->
## Share data across languages

A TypeScript cell imports R's `week` with `cell:week`, as it would any cell. The data frame arrives
as plain rows, and this cell finds the busiest day. Functions and models stay in R, so share what
they return.

The chart after it draws the `share` column of the R table's `frame` as percentages.

```ts {#busiest read="code output"}
import {week} from 'cell:week';

// The `shares` declaration describes the R rows for the TypeScript checker.
export const busiest = week.reduce((best, day) => (day.amount > best.amount ? day : best));
```

```ts {#trend read="code output"}
import {chart} from 'typerion:view';
import {frame} from 'cell:table';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Daily amounts from the R data frame',
  data: {values: frame},
  mark: {type: 'line', point: true},
  encoding: {
    x: {field: 'day', type: 'ordinal', title: null, sort: null},
    y: {field: 'share', type: 'quantitative', title: 'Share', axis: {format: '%'}}
  }
});
```

<!-- cell text -->
## Live values in text

Text can show any earlier export with `${cell.<name>.<export>}`. Write the cell's name in camel
case and the export's name as it is.

Move **amount** or change **Today**: the slider is at ${cell.gauge.amount}% and today is
${cell.week.today}, so the gauge reads "${cell.week.headline}". The busiest day is
${cell.busiest.busiest.day}, and the gauge's share of a 2 L bottle is ${cell.bottle.volume}.

In the fitted line, each additional mile per hour adds ${cell.model.slope} feet to the predicted
stopping distance.

<!-- cell rules -->
## Import another notebook

`typerion.<workspace>.<notebook>::<export>` reads what another notebook's last code cell exports.
Only the cells those exports need run here.

[The colors of stars](/examples/stars) is written in TypeScript, so R gets its data, such as
Rigel's measured temperature, but not its functions. Change `"Rigel"` to `"Betelgeuse"` to read
another star.

```r {#rigel shares="" read="code output"}
star <- "Rigel"
kelvin <- typerion.examples.stars::measuredByName[[star]][["kelvin"]]
cat(sprintf("%s measures %s K.\n", star, format(kelvin, big.mark = ",")))
```
