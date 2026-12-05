---
typerion: 1
title: "Lua imports"
summary: "Share Lua values across cells and notebooks."
preview: "entry"
---

<!-- cell intro -->
Choose **Edit a copy** to change any of it.

## Share a value

A Lua cell returns a table to share its fields with later cells. Here the golden ratio comes from the
math constants notebook.
Move **Amount** to redraw the gauge.

```lua {#entry read="code output"}
local ui = require("typerion.input")
local svg = require("typerion.view").svg
local math_constants = require("typerion.constants.math")
local ratio = math_constants.GOLDEN_RATIO
local amount = ui.slider({min=0, max=100, value=40, step=1, unit="%", label="Amount"})
local ink = ui.choice({options={"blue", "orange", "green", "red", "violet"}, value="blue", label="Ink"})

local SIZE = 200
local RING_WIDTH = 18
local RADIUS = SIZE / 2 - RING_WIDTH
local CIRCUMFERENCE = 2 * math.pi * RADIUS
svg(string.format([[
<svg viewBox="0 0 %d %d" width="240" role="img" aria-label="A gauge at %d%%">
  <circle data-ink="grey" cx="100" cy="100" r="%g" fill="none" stroke="currentColor"
    stroke-width="%d" opacity="0.15" />
  <circle data-ink="%s" cx="100" cy="100" r="%g" fill="none" stroke="currentColor"
    stroke-width="%d" stroke-dasharray="%g %g" transform="rotate(-90 100 100)" />
  <text data-ink="%s" x="100" y="100" text-anchor="middle" dominant-baseline="central"
    font-size="36" fill="currentColor">%d%%</text>
</svg>]], SIZE, SIZE, amount, RADIUS, RING_WIDTH, ink, RADIUS, RING_WIDTH,
  CIRCUMFERENCE * amount / 100, CIRCUMFERENCE, ink, amount))
return {ratio = ratio, amount = amount, ink = ink}
```

## Import an earlier cell

Use `require("cell.<name>")` to read the table returned by another cell.
Divide the gauge's amount by the golden ratio.

```lua {#scaled read="code output"}
local entry = require("cell.entry")
local scaled = entry.amount / entry.ratio
print(string.format("Scaled amount: %.3f", scaled))
return {scaled = scaled}
```

## Use Lua values in TypeScript

Plain data can cross languages. The TypeScript cell reads the values Lua returned.

```ts {#check read="code output"}
import {amount, ink} from 'cell:entry';
import {scaled} from 'cell:scaled';

export const rounded = Math.round(scaled * 1000) / 1000;
export const gauge = `${amount}% in ${ink}`;
```

## Missing values

Missing fields in rows are plain `nil`.

```csv {#readings read="code"}
x,y
1,
2,4
```

```lua {#missing-field read="code output"}
local readings = require("cell.readings").rows
for _, row in ipairs(readings) do
  if row.y == nil then
    print("Missing y for x =", row.x)
  end
end
return {rows = readings}
```

An array uses a null value to keep a missing slot.
The array null value is truthy, so compare it with `null` instead of using an `if` test.

```lua {#missing-element read="code output"}
local null = require("typerion.value").null
local values = {1, null, 3}
print(values[2])
return {values = values}
```
