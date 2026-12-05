# Inputs

Declare a control in a cell’s code. It appears under the cell’s result. In TypeScript it is a
signal: read it with `.get()`. In Python, R and Lua it is the value itself, and moving it runs the cell
again. A label defaults to the name the control is exported as in TypeScript, and to the name it's
assigned to in Python and R. Give a Lua control its `label` explicitly.

## The controls

The same calls in TypeScript, Python and R, from `typerion:input`, `typerion.input`, which Python
imports as `ui` to avoid a name conflict with `datetime.date`, and `typerion::`. Each takes named options:
one object in TypeScript, as `slider({min: 0, max: 10, value: 5})`, keywords in Python, as
`ui.slider(min=0, max=10, value=5)`, and arguments in R, as `typerion::slider(min = 0, max = 10, value = 5)`.
In R, `datetime`'s zone is `tz`, as in Python. A `unit` shows beside the value as written, such as `'m/s'`.

Lua reads controls from `require("typerion.input")` and takes options in a table:
`ui.slider({min=0, max=10, value=5, label="Amount"})`. See `lua`.

- `slider(min, max, value, step, unit)`: a number. Give `step`, or a drag hands out long floats. A pair
  for `value` draws two thumbs and always reads low then high. `scale: 'log'` spreads orders of
  magnitude evenly. `reverse: true` puts `max` at the left, so it follows a chart axis that runs high to low, such as temperature on a star chart.
- `number(value, min, max, step, unit)`: a typed number, for one with no sensible range.
- `text(value, placeholder, lines)`: text. More than one line is a box.
- `date(value, min, max)`: a day, at midnight UTC in TypeScript, as a data cell's dates are. A pair
  picks a range.
- `datetime(value)`: a date and time on the reader's own clock, or on one zone's: `timeZone` in
  TypeScript, `tz` in Python, such as `'Europe/London'`.
- `color(value)`: a hex color.
- `choice(options, value)`: one of several. An option may be `{value, label}`, to show words other
  than its value.
- `multiselect(options, value)`: any number of options, in the options' order.
- `toggle(value, label)`: on or off.
- `button(label)`: counts presses from 0. Code that reads it runs at 0, so an action waits for 1.
- `play(duration, loop, autoplay)`: seconds elapsed, with play and restart buttons. `autoplay` starts
  it on its own, unless the reader asked for less motion.
- `file(accept)`: a reader's own file. In TypeScript it is a `File`,
  and `isEmpty` says whether there is one. In Python it is a `File` with `path`, `name`, `size` and
  `type`, which opens as a path, as `pd.read_csv(chosen)` does, or `None` until there is one.
  `multiple` takes several, as a list, empty until the reader chooses.

In R, `file` is a path, or `NULL` until the reader chooses one. What each other control gives an R cell
is in `r`.

````markdown
---
typerion: 1
title: 'Controls'
---

```ts {#entry read="code output"}
import {choice, slider, toggle} from 'typerion:input';

export const speed = slider({label: 'Speed', min: 0, max: 30, value: 12, step: 0.5, unit: 'm/s'});
export const planet = choice({label: 'Planet', options: ['Mercury', 'Venus', 'Earth'], value: 'Earth'});
export const isMetric = toggle({label: 'Metric', value: true});
```

```python {#gauge read="code output"}
import typerion.input as ui

amount = ui.slider(min=0, max=100, value=40, step=1, unit='%', label='Amount')
when = ui.datetime(value='2026-03-13T09:00', tz='Europe/London', label='When')

__all__ = ['amount', 'when']
```
````

A cell may hold only controls. A reader sees a cell's controls as part of its output, so they show
with no `read=`, and `read=""` hides them along with everything else.

## Picks are inputs too

A table with `select`, `'one'` or `'many'`, is an input in TypeScript, Python, R and Lua, as
`typerion::table(frame, select = "many", key = "name")` in R: the reader's picks are its value. In
TypeScript, a chart with `pick` is one too. See `typescript`.

## Signals, in TypeScript

`signal(value)` holds a value of the cell's own, `computed(…)` derives one, and `effect(…)` runs code
whenever what it read changes, without running the cell again. Code may set most controls, as a reader
does. Read a signal at the top level and the whole cell runs again. Read it inside an `effect` or
`canvas` and only that part does.
