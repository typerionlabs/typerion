---
typerion: 1
title: "R imports"
summary: "Connect controls to displays and reuse R values across cells and notebooks."
preview: "entry"
---

<!-- cell intro -->
Use R imports to connect controls to displays and reuse values from other cells or notebooks.
You need basic R. Move **amount** below to change the gauge.
Choose **Edit a copy** to change the code.

## Controls and values

Use the `typerion::` namespace for controls and displays. It distinguishes Typerion's functions
from base R functions such as `text` and `table`.

Each control returns its current value, not a signal that needs `.get()`.
Changing a control runs the cell again. Mark a value with `#' @export` to share it with later cells.

Move **amount** to change the gauge, turn off **Fill the gauge** to dim it, or choose another **ink**.
The `data-ink` attributes make the SVG follow the page theme.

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
`play` returns elapsed seconds. Start **seconds** to turn the clock's hand, then pause or restart it.
Each tick runs the R cell again. For animation without rerunning the whole cell, use a
TypeScript drawing callback.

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
`button` returns a count of presses, starting at zero. Press **Roll the die** to generate a face.
The count seeds the random generator, so rerunning with the same count produces the same face.
A new press can still produce the previous face.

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

Read an earlier cell's shared values with `cell.<name>::<export>`.
Replace dashes in the cell name with underscores. This example reads `amount` and `is_filled`
from `cell.gauge`. `GOLDEN_RATIO` comes from the constants set `typerion.constants.math`.

R's ordinary vectors, lists and data frames use copy-on-modify.
Changing them here does not change the cell that produced them. Environments, R6 objects,
`data.table` reference writes and external pointers do not have this protection.

Choose **Today** and **Rest days** to change the week used by the charts below.
Today gets the slider's amount. Each day farther from today divides that amount by another power
of `GOLDEN_RATIO`, then rounds it. Rest days get zero.
The exported `week` is a data frame that later R cells read directly.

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

The bar chart reads `week` and draws each day's amount with base R inside `typerion::chart`.
The dashed line marks the daily goal. Bars outside **Amount band** are dimmed, and days in
**Away** appear as outlines.

Try the controls in groups:

- Change **Amount band** or **Daily goal** to compare the amounts with a range or target.
- Change **Title** or add **Notes** below the day labels. **Bar color** changes the bars' color.
- Set **Week of** to date the bars from that week's Monday. **Away** outlines days in its chosen range.
- Set **Reminder** to show a date and time below the title, using your local time.

With `pick = "x"`, `chart` also returns the chosen categories.
Click a bar, drag across several, or use the **Days** checkboxes. The `picks` cell below reads the result.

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

The running-total chart adds each day's amount to the days before it. Its time axis returns a
date range rather than category labels. Drag across the chart or set the dates in the control below it.
Compare `span_days` in the `picks` cell with `chart_days`, the bar chart's category labels.
With no range picked, the result spans the whole week.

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

Choose a small text file with **upload** and check its line count below.
`typerion::file` returns a path that `readLines` can read, or `NULL` before you choose one.
An empty file also has zero lines. The chosen file stays in your browser.

```r {#upload shares=lines:number read="code output"}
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
An empty table pick means no rows. An unselected chart axis means its whole extent.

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

`library(glue)` loads a browser-compatible build of the CRAN package through webR.
The package loads when the cell uses it. This notebook has no package-version lock.

This cell converts the gauge's share of a two-liter bottle into cups. Move **amount** and check
`volume`, which also appears in the text below.

```r {#bottle shares=volume:string read="code output"}
library(glue)

CUPS_PER_LITER <- 4.22675
liters <- cell.gauge::amount / 100 * 2
#' @export
volume <- as.character(glue("{format(liters * CUPS_PER_LITER, digits = 2)} cups"))
```

<!-- cell r-objects -->
### Share an R model

R cells can share fitted models with other R cells. The `model` cell fits stopping distance against
speed in R's built-in `cars` data. It prints confidence intervals for the fitted coefficients.
The `predicted` cell reads `fit` to show predicted distances and confidence intervals at three speeds.

Change a speed in `speeds` to try another prediction. The model stays in R.
To use its predictions in another language, export the resulting data.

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

TypeScript imports R data with the same `cell:<name>` syntax it uses for TypeScript cells.
The `week` data frame arrives as plain rows, so this cell needs no `.get()`.
It finds the day with the largest amount and runs again when the R week changes.
R functions and models stay in R. Share their results as data for another language.

The chart after it reads `frame` from the R table cell and draws its `share` column as percentages.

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

A text cell needs no imports. The expression `${cell.<name>.<export>}` reads an earlier export.
Write the cell name in camel case and leave the export's name unchanged.
The live values below update when their source values change.

Move **amount** or change **Today**: the slider is at ${cell.gauge.amount}% and today is
${cell.week.today}, so the gauge reads "${cell.week.headline}". The busiest day is
${cell.busiest.busiest.day}, and the gauge's share of a 2 L bottle is ${cell.bottle.volume}.

In the fitted line, each additional mile per hour adds ${cell.model.slope} feet to the predicted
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
