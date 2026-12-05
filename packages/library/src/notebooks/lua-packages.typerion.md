---
typerion: 1
title: "Lua packages"
summary: "Read and write JSON with a pinned Lua package."
preview: "parsed"
---

<!-- cell intro -->
Import a pinned Lua package by the module it provides.
Choose **Edit a copy** to change and run any cell below.

## Read JSON

`lunajson` reads JSON into ordinary Lua tables.
Multiply each item's quantity by its price.

```lua {#parsed read="code output"}
local json = require("lunajson")
local svg = require("typerion.view").svg
local rows = json.decode([[
[
  {"item":"Pens","quantity":12,"price":1.5},
  {"item":"Notebooks","quantity":4,"price":6},
  {"item":"Folders","quantity":6,"price":2}
]
]])
local ROW_HEIGHT = 56
local DOLLAR_WIDTH = 7
local bars = {}
for index, row in ipairs(rows) do
  row.total = row.quantity * row.price
  local y = index * ROW_HEIGHT
  bars[#bars + 1] = string.format([[
  <text x="16" y="%d" font-size="20" fill="currentColor">%s</text>
  <rect data-ink="blue" x="132" y="%d" width="%g" height="30" rx="3" fill="currentColor" />
  <text x="400" y="%d" text-anchor="end" font-size="20" fill="currentColor">$%.0f</text>
]], y + 22, row.item, y, row.total * DOLLAR_WIDTH, y + 22, row.total)
end
svg([[
<svg viewBox="0 0 420 220" width="420" role="img" aria-label="Line totals for a sample order">
  <text x="210" y="28" text-anchor="middle" font-size="22" fill="currentColor">Sample order</text>
]] .. table.concat(bars) .. "</svg>")
return {rows = rows}
```

## Write JSON

Use the same package to write the shared rows back to JSON.

```lua {#encoded read="code output"}
local json = require("lunajson")
local rows = require("cell.parsed").rows
local text = json.encode(rows)
print(text)
return {text = text}
```

Packages that need compiled C code, such as `lpeg`, cannot run in the browser.

```toml {.lock}
[luarocks]
lunajson = {version = "1.2.4-1", sha256 = "f19f1de80f6ea34a2dbbb3deccf88f02fb348ccfca204bc0d7c219fe4f57e325", lua = {modules = {"lunajson" = "lunajson/src/lunajson.lua", "lunajson.decoder" = "lunajson/src/lunajson/decoder.lua", "lunajson.encoder" = "lunajson/src/lunajson/encoder.lua", "lunajson.sax" = "lunajson/src/lunajson/sax.lua"}, files = {"lunajson/src/lunajson.lua" = "86dad283b5d0e038244ec28e4329f9a9e8d9a3ead2c80d2bc72d2b089a6da309", "lunajson/src/lunajson/decoder.lua" = "713406e5bf8d4824200ff5b1d0004e756e2db7ec71edd910ad548f7eec01145b", "lunajson/src/lunajson/encoder.lua" = "acc7dd060e98f875784abde5520ddd562a8f4c5325cb581b87e11bd031bd0480", "lunajson/src/lunajson/sax.lua" = "3706e7f8f7abb3b24e43e96d967334696bdd4bb61f0e9071056acd5ee17c24a8"}}}

[resolved.luarocks]
lunajson = {version = "1.2.4-1", sha256 = "f19f1de80f6ea34a2dbbb3deccf88f02fb348ccfca204bc0d7c219fe4f57e325", root = true, closure_sha256 = "ad696c233a530ca548a289794f303ae8c7eed7652f4912b0c72f544b4cf4a402", lua = {modules = {"lunajson" = "lunajson/src/lunajson.lua", "lunajson.decoder" = "lunajson/src/lunajson/decoder.lua", "lunajson.encoder" = "lunajson/src/lunajson/encoder.lua", "lunajson.sax" = "lunajson/src/lunajson/sax.lua"}, files = {"lunajson/src/lunajson.lua" = "86dad283b5d0e038244ec28e4329f9a9e8d9a3ead2c80d2bc72d2b089a6da309", "lunajson/src/lunajson/decoder.lua" = "713406e5bf8d4824200ff5b1d0004e756e2db7ec71edd910ad548f7eec01145b", "lunajson/src/lunajson/encoder.lua" = "acc7dd060e98f875784abde5520ddd562a8f4c5325cb581b87e11bd031bd0480", "lunajson/src/lunajson/sax.lua" = "3706e7f8f7abb3b24e43e96d967334696bdd4bb61f0e9071056acd5ee17c24a8"}}}
```
