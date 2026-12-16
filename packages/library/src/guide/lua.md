# Lua

A Lua cell runs Lua 5.4 in the browser. It shares values by returning a table, whose fields later
cells read with `require("cell.<name>")`. `require("typerion.constants.math")` reads the math
constants notebook. `print` writes to the cell's log. See `cells-and-values`.

## The modules

- `typerion.input`: `slider`, `number`, `text`, `date`, `datetime`, `color`, `file`, `play`, `choice`,
  `multiselect`, `toggle` and `button`. Each takes options in a table and returns its current value.
  Moving a control runs its cell again. Give controls a `label`. See `inputs`.
- `typerion.view`: `chart(spec, options)`, `table(rows, options)` and `svg(markup)`.
  `chart` draws a Vega-Lite specification. Its `pick` option takes `x`, `y`, `xy` or `color`.
  `table` takes `select="one"` or `select="many"` and a column name as `key` to return selected rows.
  Give each figure or interactive table its own cell.
- `typerion.value`: helpers for dates, bytes, column schemas and missing array slots.
  Ordinary rows, numbers, strings and tables need no value helper.

A missing field in a row is plain `nil`. A missing slot in an array is
`require("typerion.value").null`, which is truthy: compare with it rather than test it with `if`.

Import a pinned Lua package by the module it provides. Use **Dependencies** to pin a pure-Lua rock
from LuaRocks before requiring it, such as `require("lunajson")`. See `packages`.

## A control and a shared value

````markdown
---
typerion: 1
title: 'Lua values'
---

```lua {#amount read="code output"}
local ui = require("typerion.input")
local amount = ui.slider({min=0, max=10, value=5, step=1, label="Amount"})
return {doubled=amount * 2}
```

```ts {#doubled read="code output"}
import {doubled} from 'cell:amount';

export const result = doubled;
```
````
