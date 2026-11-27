---
typerion: 1
title: "R imports"
summary: "What an R cell can read and show, with working examples."
preview: "entry"
---

<!-- cell intro -->
Use R imports to connect controls to displays and reuse values from other cells or notebooks.
You need basic R. Choose **Edit a copy** to change the examples.

## Controls and values

Use the `typerion::` namespace for controls and displays. It distinguishes Typerion's functions
from base R functions such as `text` and `table`.

Each control returns its current value, and changing it runs the cell again. Move **amount** to
change the gauge, turn off **Fill the gauge** to dim it, or choose another **ink**.
The `data-ink` attributes make the SVG follow the page theme.

```r {#gauge shares="amount:number is_filled:boolean ink:string" read="code output"}
SIZE <- 200
RING_WIDTH <- 18
RADIUS <- SIZE / 2 - RING_WIDTH
# An SVG arc that starts and ends at one point draws nothing, so a full gauge stops just short.
FULLEST <- 0.9999

# Each input returns its value, and the cell runs again when the reader moves its control, which sits
# under this cell's output. A label defaults to the name the value is assigned to. A name marked
# @export is shared with other cells.
#' @export
amount <- typerion::slider(min = 0, max = 100, value = 40, step = 1, unit = "%")
#' @export
is_filled <- typerion::toggle(value = TRUE, label = "Fill the gauge")
# A handful of options is a row of chips, which wraps on a narrow phone rather than hiding one.
#' @export
ink <- typerion::choice(options = c("blue", "orange", "green", "red", "violet"), value = "blue")

point <- function(turns) {
  angle <- turns * 2 * pi - pi / 2
  c(SIZE / 2 + RADIUS * cos(angle), SIZE / 2 + RADIUS * sin(angle))
}
share <- min(amount / 100, FULLEST)
start <- point(0)
end <- point(share)

# svg shows an SVG string as a figure. data-ink takes one of the theme's inks.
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
`play` returns elapsed seconds. Start **seconds**, then pause or restart it to move the clock's
hand. Each tick runs the R cell again; a TypeScript drawing can animate without rerunning its
whole cell.

```r {#clock shares="" read="code output"}
SECONDS <- 10
SIZE <- 120
HAND <- 44

# Seconds on the clock, with play and restart buttons. Each tick runs the cell again, as fast as R
# draws, so a clock here suits steps a reader can follow. Smooth motion belongs in a TypeScript view.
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
`button` returns a count of presses, starting at zero. Press **Roll the die** to run the next cell
with a new count. That count seeds the random generator, so the same count produces the same face.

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

# How many times the reader has pressed, from 0. Each press runs the cell again. The count seeds the
# roll, so a run with the same count rolls the same face.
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

An R cell shares each name marked `#' @export`. A later R cell reads it as
`cell.<name>::<export>`, writing dashes in a cell name as underscores.
R's ordinary vectors, lists and data frames use copy-on-modify.
Changing them in this cell does not change the producer. Environments, R6 objects,
data.table reference writes and external pointers are not isolated.
Here, `cell.gauge` supplies the amount and fill state, while `typerion.constants.math` supplies
`GOLDEN_RATIO`, the golden ratio, from a constants set.

Choose **Today** and **Rest days** to change the week used by the charts below. Today gets the
slider's amount; each day away divides it by another power of `GOLDEN_RATIO`, and a rest day gets zero.
The exported `week` is a data frame that later R cells read directly.

```r {#week shares="today:string week:{day:string;amount:number}[] headline:string" read="code output"}
WEEKDAYS <- c("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

# Past a handful of options the same call renders a menu.
#' @export
today <- typerion::choice(options = WEEKDAYS, value = "Wednesday", label = "Today")
# Any number of options, or none, as chips that each turn on and off. Its value is the picks.
rest_days <- typerion::multiselect(options = WEEKDAYS, value = c("Saturday", "Sunday"), label = "Rest days")

amount <- cell.gauge::amount
phi <- typerion.constants.math::GOLDEN_RATIO

# Today has the slider's amount, each day away from today φ times less, and a rest day none.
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

This cell imports the week's data frame and draws a base R plot. Plain `barplot()` draws a figure
on its own. Here `typerion::chart()` also returns the reader's day pick for the cells below.
Try **Amount band**: bars within its two values stay opaque. **Daily goal** moves the dashed line.

Change **Title** or add **Notes** under the day labels. **Week of** supplies a `Date` and dates the
bars from that week's Monday; **Away** supplies a pair of dates and outlines those days.
**Reminder** supplies a `POSIXct` in your local time, while **Bar color** sets the bars' color.

With `pick = "x"`, `chart` also returns the reader's pick. Click a bar, drag across several, or use
the day checkboxes. The `picks` cell below reads the chosen categories.

```r {#entry shares="band:number[] goal:number title:string notes:string start:Date away:Date[] reminder:Date bar_color:string day_pick:import('typerion:view').Pick<string>" read="code output"}
# A pair for a slider's value draws two thumbs, and returns a pair that always reads low then high. Its
# days show in full ink, and the rest muted. Each value is a box as well: tap it, type a number, press Enter.
#' @export
band <- typerion::slider(min = 0, max = 100, value = c(20, 60), step = 1, unit = "%", label = "Amount band")

# A number with no sensible range is typed, and held to any bounds it has. It draws the goal line.
#' @export
goal <- typerion::number(value = 20, min = 0, unit = "%", label = "Daily goal")

# Text on one line names the chart, and text on several lines is its caption. The cell runs again once
# typing pauses. Written with typerion:: because base R has a text() of its own, for plots, and a
# date() for the time.
#' @export
title <- typerion::text(value = "The week", placeholder = "Name the week", label = "Title")
#' @export
notes <- typerion::text(value = "", lines = 3, placeholder = "A caption for the chart", label = "Notes")

# A day, typed or picked from a calendar, as a time at midnight UTC, the way a data cell's dates are.
# The bars are dated in the week it falls in, from its Monday.
#' @export
start <- typerion::date(value = "2026-10-26", label = "Week of")

# A pair for a date's value picks a range from one calendar, and returns a pair that always reads start
# then end. Its days are drawn as outlines.
#' @export
away <- typerion::date(value = c("2026-10-27", "2026-10-28"), label = "Away")

# A date and time on the reader's own clock, so nine is nine in the morning wherever they read it, with
# their zone attached. It names the reminder under the title.
#' @export
reminder <- typerion::datetime(value = "2026-10-29T09:00", label = "Reminder")

# A color, as hex, which the bars are drawn in.
#' @export
bar_color <- typerion::color(value = "#4682b4", label = "Bar color")

week <- cell.week::week
monday <- as.Date(start) - (as.integer(format(as.Date(start), "%u")) - 1)
day_dates <- monday + seq_len(nrow(week)) - 1
dates <- paste(substr(week$day, 1, 3), as.integer(format(day_dates, "%d")))
is_in_band <- week$amount >= band[1] & week$amount <= band[2]
is_away <- day_dates >= as.Date(away[1]) & day_dates <= as.Date(away[2])
# Read on the reminder's own clock, which is the reader's.
when <- paste0(format(reminder, "%a"), " ", as.integer(format(reminder, "%d")), ", ", format(reminder, "%H:%M"))
reached <- sum(week$amount >= goal)
caption <- strsplit(trimws(notes), "\n", fixed = TRUE)[[1]]

fill <- ifelse(is_in_band, bar_color, adjustcolor(bar_color, alpha.f = 0.25))

# With pick, the chart is an input too: a click on a bar picks its day, a drag across bars picks those it
# covers, and the days' pills under the chart pick by keyboard.
#' @export
day_pick <- typerion::chart({
  # Room under the days for each line of the caption.
  par(mar = c(3 + length(caption), 4, 5, 1))
  barplot(
    week$amount,
    names.arg = dates,
    ylab = "Amount (%)",
    ylim = c(0, max(week$amount, goal, 1) * 1.05),
    # A day away is its outline alone.
    col = ifelse(is_away, NA, fill),
    border = ifelse(is_away, fill, NA)
  )
  # The title over the two lines under it. graphics:: because this cell has a title of its own.
  graphics::title(main = title, line = 2.6)
  mtext(sprintf("%d of %d days reach the %g%% goal", reached, nrow(week), goal), side = 3, line = 1.3)
  mtext(paste("Reminder", when), side = 3, line = 0.3)
  # A rule across the whole chart at the goal.
  abline(h = goal, lty = "dashed")
  # The caption sits under the days, a line for each of its lines.
  if (length(caption) > 0) mtext(caption, side = 1, line = 2 + seq_along(caption), adj = 0)
}, pick = "x", label = "Days")
```

<!-- cell date-picks -->
## Pick a date range

The running total uses a time axis, so its pick is a pair of dates. Drag across the chart or change
the dates in its control. Compare `span_days` in the `picks` cell with `chart_days`, the bar chart's
category labels.

```r {#running shares=span:import('typerion:view').Pick<Date> read="code output"}
week <- cell.week::week
start <- cell.entry::start
monday <- as.Date(start) - (as.integer(format(as.Date(start), "%u")) - 1)
day_dates <- monday + seq_len(nrow(week)) - 1

# A time axis picks a range of days: drag across the chart, or set the dates under it.
#' @export
span <- typerion::chart(
  plot(day_dates, cumsum(week$amount), type = "l", xlab = "Day", ylab = "Running total (%)"),
  alt = "The running total through the week", pick = "x"
)
```

<!-- cell reader-file -->
## Read a file

Choose a small text file and check its line count below. `typerion::file` returns a path that
`readLines` can read, or `NULL` before you choose one.

```r {#upload shares=lines:number read="code output"}
# A file the reader chooses, which never leaves their browser, as a path that readLines and read.csv
# read. It is NULL until there is one.
upload <- typerion::file(accept = c(".txt", ".csv", ".md"))

#' @export
lines <- if (is.null(upload)) 0 else length(readLines(upload, warn = FALSE))
```

<!-- cell upload-lines -->
Lines in the file: ${cell.upload.lines}.

<!-- cell table-picks -->
## Pick table rows

`typerion::table` displays a data frame and, with `select = "many"`, returns the selected rows as
another data frame with the same columns.

Select **Wednesday**, then move **amount**. The `day` key keeps the selection on Wednesday as
its amount changes. The next cell reads both the table and chart picks: look at `picked_days`
and `picked_amount` for the table, `chart_days` for the bars, and `span_days` for the date range.
An empty table selection means no rows; an unselected chart axis means its whole extent.

```r {#table shares="frame:{day:string;amount:number;share:number}[] picked:{day:string;amount:number;share:number}[]" read="code output"}
# typerion::table shows a data frame, which a reader can sort and page. It's written with typerion::
# because base R's own table() counts values.
#' @export
frame <- transform(cell.week::week, share = amount / 100)

# With select, the reader picks rows too, and the table returns a data frame of them, with the same
# columns. Each pick runs this cell again, as a moved control does. The key keeps a pick on its day
# while the slider changes the amounts.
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

# A chart's pick is in the chart's own units: the week chart's days as it labels them, and the running
# total's days as Dates. Nothing picked means everything.
#' @export
chart_days <- as.list(cell.entry::day_pick$categories)
#' @export
span_days <- as.list(format(cell.running::span$range))
```

<!-- cell packages -->
## Import a package

`library(glue)` loads a package from webR's build of CRAN. Packages load when a cell uses them;
the notebook's lock records their versions.

This cell converts the gauge's share of a two-liter bottle into cups. Move **amount** and check
`volume`, which also appears in the text below.

```r {#bottle shares=volume:string read="code output"}
library(glue)

# A package installs from webR's build of CRAN the first time a cell uses it, and the notebook pins it
# to that version.
CUPS_PER_LITER <- 4.22675
liters <- cell.gauge::amount / 100 * 2
#' @export
volume <- as.character(glue("{format(liters * CUPS_PER_LITER, digits = 2)} cups"))
```

<!-- cell r-objects -->
## Share an R model

R cells can share whole models with other R cells. This cell fits stopping distance against speed
in R's built-in `cars` data and prints confidence intervals for the fitted coefficients.
The next cell imports `fit` to predict stopping distances at three speeds.

Change a speed in `speeds` to try the prediction. Other languages can read the resulting data,
while the model itself stays in R.

```r {#model shares="fit:R slope:number" read="code output"}
#' @export
fit <- lm(dist ~ speed, data = cars)
#' @export
slope <- round(unname(coef(fit)[["speed"]]), 2)
round(confint(fit), 2)
```

```r {#predicted shares="" read="code output"}
# A model is R's alone, so it crosses to R cells whole, and other languages get what it computes.
speeds <- data.frame(speed = c(10, 20, 30))
typerion::table(cbind(speeds, round(predict(cell.model::fit, speeds, interval = "confidence"), 1)))
```

<!-- cell language-bridge -->
## Share data with TypeScript

TypeScript imports R data with the same `cell:<name>` syntax it uses for TypeScript cells.
The `week` data frame arrives as plain rows, so this cell needs no `.get()`.
It finds the day with the largest amount and runs again when the R week changes.

The chart after it reads `frame` from the R table cell and draws its `share` column as percentages.

```ts {#busiest read="code output"}
import {week} from 'cell:week';

// An R cell's values reach TypeScript as data, typed from its last run: hover week to see its columns.
export const busiest = week.reduce((best, day) => (day.amount > best.amount ? day : best));
```

```ts {#trend read="code output"}
import {chart} from 'typerion:view';
import {frame} from 'cell:table';

// A data frame arrives as rows, so a TypeScript cell can chart it in the page's theme.
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'The week of the amount, from R',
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

A text cell needs no imports: `${cell.<name>.<export>}` reads an earlier export. Write the cell
name in camel case and leave the export's name unchanged.

Move **amount** or change **Today**: the slider is at ${cell.gauge.amount}% and today is
${cell.week.today}, so the gauge reads "${cell.week.headline}". The busiest day is
${cell.busiest.busiest.day}, and the gauge's share of a 2 L bottle is ${cell.bottle.volume}.

In the fitted line, each additional mile per hour added ${cell.model.slope} feet to the predicted
stopping distance.

<!-- cell rules -->
## Import another notebook

Read another notebook's exports cell, its last code cell, with
`typerion.<workspace>.<notebook>::<export>`. Only the cells needed by those exports run with the import.

[The colors of stars](/examples/stars) is written in TypeScript. R can read its data,
including the measured temperature for Rigel, while its TypeScript functions stay in TypeScript.
Change `"Rigel"` to `"Betelgeuse"` to read another entry.

```r {#rigel shares="" read="code output"}
star <- "Rigel"
kelvin <- typerion.examples.stars::measuredByName[[star]][["kelvin"]]
cat(sprintf("%s measures %s K.\n", star, format(kelvin, big.mark = ",")))
```
