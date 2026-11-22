---
typerion: 1
title: "R imports"
summary: "Everything an R cell can read and show, with an example of each."
preview: "entry"
---

<!-- cell intro -->
Everything an R cell can read and show, with its code. Most cells follow one amount, which the gauge's
slider sets. Move it and watch the cells below run again. A chart here is an input. The chart notebooks draw every kind of
chart in every language: [Over time and spread](/examples/over-time-and-spread), [Comparing](/examples/comparing),
[Parts and flows](/examples/parts-and-flows) and [Maps](/examples/maps).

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

```r {#week shares="today:string week:{day:string;amount:number}[] headline:string" read="code output"}
WEEKDAYS <- c("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

# Past a handful of options the same call renders a menu.
#' @export
today <- typerion::choice(options = WEEKDAYS, value = "Wednesday", label = "Today")
# Any number of options, or none, as chips that each turn on and off. Its value is the picks.
rest_days <- typerion::multiselect(options = WEEKDAYS, value = c("Saturday", "Sunday"), label = "Rest days")

# Another cell's shared names read as cell.<name>::<export>, as a package's do. The golden ratio comes
# from a constants node, read the same way.
amount <- cell.gauge::amount
phi <- typerion.math.constants::PHI

# Today has the slider's amount, each day away from today φ times less, and a rest day none.
away <- abs(seq_along(WEEKDAYS) - match(today, WEEKDAYS))
#' @export
week <- data.frame(day = WEEKDAYS, amount = ifelse(WEEKDAYS %in% rest_days, 0, round(amount / phi^away)))
#' @export
headline <- if (cell.gauge::is_filled) paste0(amount, "% filled") else "an empty gauge"

# What a cell prints goes to its log.
cat(sprintf("φ is %.6f\n", phi))
```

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

```r {#upload shares=lines:number read="code output"}
# A file the reader chooses, which never leaves their browser, as a path that readLines and read.csv
# read. It is NULL until there is one.
upload <- typerion::file(accept = c(".txt", ".csv", ".md"))

#' @export
lines <- if (is.null(upload)) 0 else length(readLines(upload, warn = FALSE))
```

<!-- cell upload-lines -->
Lines in the file: ${cell.upload.lines}.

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

```r {#bottle shares=volume:string read="code output"}
library(glue)

# A package installs from webR's build of CRAN the first time a cell uses it, and the notebook pins it
# to that version.
CUPS_PER_LITRE <- 4.22675
litres <- cell.gauge::amount / 100 * 2
#' @export
volume <- as.character(glue("{format(litres * CUPS_PER_LITRE, digits = 2)} cups"))
```

```r {#model shares="fit:R slope:number" read="code output"}
# What R is for, with nothing to install: a straight line through how far cars took to stop by how
# fast they went, from the cars data R comes with, and how sure the fit is of it.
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
## R values in text

A text cell reads an R cell's values as it reads TypeScript's, as `cell.<name>.<export>`: the slider
is at ${cell.gauge.amount}% and today is ${cell.week.today}, so the gauge reads "${cell.week.headline}",
the busiest day is ${cell.busiest.busiest.day}, and the gauge's share of a 2 L bottle is
${cell.bottle.volume}. Each mile an hour faster added ${cell.model.slope} feet to a car's stop.

<!-- cell rules -->
## The rules

An R cell shares each name marked `#' @export`, and another R cell reads it as `cell.<name>::<export>`,
with dashes as underscores. Data crosses to TypeScript and Python cells, and a function or a model stays
with R cells. A cell runs again when a control it declares moves or a cell it reads runs again. R
redraws a figure by running its cell, so smooth drawing belongs in a TypeScript view, which reads R's
values as data. Open **Edit** to change any of it.
