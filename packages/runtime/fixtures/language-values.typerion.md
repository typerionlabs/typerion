---
typerion: 1
title: 'Language value exchanges'
summary: 'Every ordered language pair preserves shared data and computes with its native values.'
---

```ts {#ts-origin}
export const rows = [
  {label: 'Vega', amount: 17, ok: true, missing: null},
  {label: 'π', amount: 4, ok: false, missing: 'kept'}
];
```

```py {#py-origin}
rows = [
    {'label': 'Vega', 'amount': 17, 'ok': True, 'missing': None},
    {'label': 'π', 'amount': 4, 'ok': False, 'missing': 'kept'},
]
__all__ = ['rows']
```

```r {#r-origin}
#' @export
rows <- data.frame(label = c('Vega', 'π'), amount = c(17, 4), ok = c(TRUE, FALSE), missing = c(NA_character_, 'kept'))
```

```sql {#sql-origin}
select 'Vega' as label, 17::double as amount, true as ok, NULL::varchar as missing
union all
select 'π', 4::double, false, 'kept'
order by amount desc
```

```py {#ts-py}
from cell.ts_origin import rows as input_rows
rows = [dict(label=row['label'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None) for row in input_rows]
__all__ = ['rows']
```

```r {#ts-r}
input_rows <- cell.ts_origin::rows
#' @export
rows <- data.frame(label = input_rows$label, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing))
```

```sql {#ts-sql}
select label, amount * 2 as amount, not ok as ok, missing is null as missing
from cell.ts_origin.rows
order by amount desc
```

```ts {#py-ts}
import {rows as input} from 'cell:py-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  label: row.label,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null || row.missing === undefined
}));
```

```r {#py-r}
input_rows <- cell.py_origin::rows
#' @export
rows <- data.frame(label = input_rows$label, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing))
```

```sql {#py-sql}
select label, amount * 2 as amount, not ok as ok, missing is null as missing
from cell.py_origin.rows
order by amount desc
```

```ts {#r-ts}
import {rows as input} from 'cell:r-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  label: row.label,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null || row.missing === undefined
}));
```

```py {#r-py}
from cell.r_origin import rows as input_rows
rows = [dict(label=row['label'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None) for row in input_rows]
__all__ = ['rows']
```

```sql {#r-sql}
select label, amount * 2 as amount, not ok as ok, missing is null as missing
from cell.r_origin.rows
order by amount desc
```

```ts {#sql-ts}
import {rows as input} from 'cell:sql-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  label: row.label,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null || row.missing === undefined
}));
```

```py {#sql-py}
from cell.sql_origin import rows as input_rows
rows = [dict(label=row['label'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None) for row in input_rows]
__all__ = ['rows']
```

```r {#sql-r}
input_rows <- cell.sql_origin::rows
#' @export
rows <- data.frame(label = input_rows$label, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing))
```

```ts {#verify-ts-py}
import {rows} from 'cell:ts-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-ts-r}
import {rows} from 'cell:ts-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-ts-sql}
import {rows} from 'cell:ts-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-py-ts}
import {rows} from 'cell:py-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-py-r}
import {rows} from 'cell:py-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-py-sql}
import {rows} from 'cell:py-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-r-ts}
import {rows} from 'cell:r-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-r-py}
import {rows} from 'cell:r-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-r-sql}
import {rows} from 'cell:r-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-sql-ts}
import {rows} from 'cell:sql-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-sql-py}
import {rows} from 'cell:sql-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-sql-r}
import {rows} from 'cell:sql-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```lua {#lua-origin}
local value = require("value")
return {rows = {{label="Vega", amount=17, ok=true, missing=value.null}, {label="π", amount=4, ok=false, missing="kept"}}}
```

```lua {#ts-lua}
local value = require("value")
local input = require("cell.ts-origin").rows
local rows = value.array()
for i, row in ipairs(input) do
  rows[i] = {label=row.label, amount=row.amount * 2, ok=not row.ok, missing=value.isnull(row.missing)}
end
return {rows=rows}
```

```lua {#py-lua}
local value = require("value")
local input = require("cell.py-origin").rows
local rows = value.array()
for i, row in ipairs(input) do
  rows[i] = {label=row.label, amount=row.amount * 2, ok=not row.ok, missing=value.isnull(row.missing)}
end
return {rows=rows}
```

```lua {#r-lua}
local value = require("value")
local input = require("cell.r-origin").rows
local rows = value.array()
for i, row in ipairs(input) do
  rows[i] = {label=row.label, amount=row.amount * 2, ok=not row.ok, missing=value.isnull(row.missing)}
end
return {rows=rows}
```

```lua {#sql-lua}
local value = require("value")
local input = require("cell.sql-origin").rows
local rows = value.array()
for i, row in ipairs(input) do
  rows[i] = {label=row.label, amount=row.amount * 2, ok=not row.ok, missing=value.isnull(row.missing)}
end
return {rows=rows}
```

```ts {#lua-ts}
import {rows as input} from 'cell:lua-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  label: row.label,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null || row.missing === undefined
}));
```

```py {#lua-py}
from cell.lua_origin import rows as input_rows
rows = [dict(label=row['label'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None) for row in input_rows]
__all__ = ['rows']
```

```r {#lua-r}
input_rows <- cell.lua_origin::rows
#' @export
rows <- data.frame(label = input_rows$label, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing))
```

```sql {#lua-sql}
select label, amount * 2 as amount, not ok as ok, missing is null as missing
from cell.lua_origin.rows
order by amount desc
```

```ts {#verify-ts-lua}
import {rows} from 'cell:ts-lua';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-py-lua}
import {rows} from 'cell:py-lua';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-r-lua}
import {rows} from 'cell:r-lua';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-sql-lua}
import {rows} from 'cell:sql-lua';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-lua-ts}
import {rows} from 'cell:lua-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-lua-py}
import {rows} from 'cell:lua-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-lua-r}
import {rows} from 'cell:lua-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```

```ts {#verify-lua-sql}
import {rows} from 'cell:lua-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(rows.map(row => [row.label, row.amount, row.ok, row.missing]));
```
