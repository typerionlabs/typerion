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

```lua {#entry read="code output"}
local math_constants = require("typerion.constants.math")
local ratio = math_constants.GOLDEN_RATIO
print(string.format("The golden ratio is %.6f", ratio))
return {ratio = ratio}
```

## Import an earlier cell

Use `require("cell.<name>")` to read the table returned by another cell. The example squares the
ratio and shares the result.

```lua {#squared read="code output"}
local entry = require("cell.entry")
local squared = entry.ratio * entry.ratio
print(string.format("Squared: %.6f", squared))
return {squared = squared}
```

## Use Lua values in TypeScript

Plain data can cross languages. The TypeScript cell reads the value Lua returned.

```ts {#check read="code output"}
import {squared} from 'cell:squared';

export const rounded = Math.round(squared * 1000) / 1000;
```
