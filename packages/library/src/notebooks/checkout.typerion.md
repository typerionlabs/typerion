---
typerion: 1
title: "How long will I wait at the checkout?"
summary: "Drag the sliders, or change the code, and the answer follows."
---

```ts {#register read="code"}
// Minutes at the register for
// each customer.
// Try 1.8, twelve seconds faster.
export const MINUTES_PER_CUSTOMER = 2;
```

```ts {#sliders read="output"}
import {slider} from 'typerion:input';

// Each slider is a number to the code below. Drag one and every cell that reads it runs again.
export const arriving = slider({label: 'Customers arriving per hour', min: 5, max: 60, value: 27, step: 1});
export const cashiers = slider({label: 'Cashiers working', min: 1, max: 4, value: 1, step: 1});
```

```ts {#line read="output"}
import {chart} from 'typerion:view';
import {MINUTES_PER_CUSTOMER} from 'cell:register';
import {arriving, cashiers} from 'cell:sliders';

const started = performance.now();

// Erlang's formula, from 1917, for customers who turn up at random: the average minutes in line.
function waitMinutes(perHour: number, open: number): number {
  const load = (perHour * MINUTES_PER_CUSTOMER) / 60;
  if (load >= open) {
    return Infinity;
  }
  let below = 0;
  let term = 1;
  for (let count = 0; count < open; count += 1) {
    below += term;
    term *= load / (count + 1);
  }
  const queued = (term * open) / (open - load);
  return ((queued / (below + queued)) * MINUTES_PER_CUSTOMER) / (open - load);
}

function describe(minutes: number): string {
  if (!Number.isFinite(minutes)) {
    return 'a line that never stops growing';
  }
  return minutes < 1 ? 'under a minute' : `${Math.round(minutes)} minutes`;
}

const wait = waitMinutes(arriving.get(), cashiers.get());
// Little's law: people at the checkout = arrivals per minute × minutes each spends there, paying included.
const ahead = Math.round(((wait + MINUTES_PER_CUSTOMER) * arriving.get()) / 60);
export const waitText = describe(wait);
export const aheadText = ahead === 1 ? '1 person' : `${ahead} people`;
export const workingText = cashiers.get() === 1 ? 'one cashier' : `${cashiers.get()} cashiers`;
const busier = waitMinutes(arriving.get() + 1, cashiers.get());
const oneMore = waitMinutes(arriving.get(), cashiers.get() + 1);
// Whole clauses, so the sentence below still reads when the line never stops growing.
export const waitClause = Number.isFinite(wait) ? `you wait ${waitText} in line` : 'the line never stops growing';
function describeBusier(): string {
  if (Number.isFinite(busier)) {
    return `makes it ${describe(busier)}`;
  }
  return Number.isFinite(wait) ? 'tips it into a line that never stops growing' : 'keeps it growing';
}
export const busierClause = describeBusier();
export const oneMoreClause = Number.isFinite(oneMore) ? `makes it ${describe(oneMore)}` : 'still isn’t enough';

const heading = () => {
  if (!Number.isFinite(wait)) {
    return 'The line never stops growing';
  }
  return wait < 1 ? 'Almost no line, under a minute’s wait' : `${aheadText} ahead of you, ${waitText} in line`;
};

const curve = Array.from({length: 60}, (_, index) => ({perHour: index + 1, minutes: waitMinutes(index + 1, cashiers.get())}));
export const workMs = performance.now() - started;

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Average minutes in line against customers arriving per hour, for the cashiers working, with a dashed line at the chosen number of customers',
  title: {text: heading(), subtitle: `With ${workingText} working`},
  height: 140,
  data: {values: curve.filter(point => point.minutes <= 60)},
  layer: [
    {mark: {type: 'line', clip: true}, encoding: {x: {field: 'perHour', type: 'quantitative', title: 'Customers per hour', scale: {domain: [0, 60]}}, y: {field: 'minutes', type: 'quantitative', title: 'Minutes in line', scale: {domain: [0, 60]}}}},
    {mark: {type: 'rule', strokeDash: [4, 4]}, encoding: {x: {datum: arriving.get()}}}
  ]
});
```

<!-- cell answer -->
With ${cell.sliders.arriving} customers arriving an hour and ${cell.line.workingText} working,
${cell.line.waitClause}. One more customer an hour ${cell.line.busierClause}, and one more cashier
${cell.line.oneMoreClause}.

`MINUTES_PER_CUSTOMER` above is code. Choose **Edit a copy**, change it to `1.8`, twelve seconds faster
at the register, and press ⌘ Enter (Ctrl Enter on Windows and Linux). The wait drops from 18 minutes to
8.

<!-- cell further -->
Further down: [checking the formula](#checking-the-formula), [your wait is the line you
find](#your-wait-is-the-line-you-find), [your receipt](#your-receipt) and [make your own](#make-your-own).

<!-- cell python-intro -->
## Checking the formula

Agner Erlang worked it out in 1917 for telephone exchanges, and it still sizes call centres and web
servers. Python checks it by playing out 300,000 customers one at a time.

```python {#simulate read="code output"}
import heapq
import platform
import random
import sys
import time

# The sliders and the line of code above, as plain numbers. Python got them by importing a cell.
from cell.line import waitText
from cell.sliders import arriving, cashiers
from cell.register import MINUTES_PER_CUSTOMER
from typerion.view import table

# Near a full checkout, the average settles only after hundreds of thousands of customers.
CUSTOMERS = 300_000
# Every fifth customer is plenty for SQL.
KEEP_EVERY = 5

started = time.perf_counter()
rng = random.Random(1)
# The minute each cashier is next free, and the minute each person at the checkout leaves.
free = [0.0] * int(cashiers)
leaving = []
clock = 0.0
total_wait = 0.0
customers = []
for number in range(CUSTOMERS):
    clock += rng.expovariate(arriving / 60)
    while leaving and leaving[0] <= clock:
        heapq.heappop(leaving)
    ahead = len(leaving)
    start = max(clock, free[0])
    done = start + rng.expovariate(1 / MINUTES_PER_CUSTOMER)
    heapq.heapreplace(free, done)
    heapq.heappush(leaving, done)
    total_wait += start - clock
    if number % KEEP_EVERY == 0:
        customers.append({'ahead': ahead, 'wait': start - clock})

# Python measures itself, for the receipt at the end.
python_ms = (time.perf_counter() - started) * 1000
python_version = platform.python_version()
python_platform = f'{sys.platform}, {platform.machine()}'

table([
    {'from': 'Erlang’s formula', 'average wait': waitText},
    {'from': f'{CUSTOMERS:,} simulated customers', 'average wait': f'{total_wait / CUSTOMERS:.1f} minutes'},
])

__all__ = ['customers', 'python_ms', 'python_version', 'python_platform', 'CUSTOMERS']
```

<!-- cell sql-intro -->
## Your wait is the line you find

The average hides who waited. Grouped by how many people they found ahead, the same customers tell
you.

```sql {#by-line read="code output"}
-- Python's customers arrive here as a table, and DuckDB answers in the same page.
select
  case
    when ahead = 0 then 'nobody'
    when ahead < 5 then '1 to 4'
    when ahead < 10 then '5 to 9'
    when ahead < 20 then '10 to 19'
    else '20 or more'
  end as people_ahead,
  round(100 * count(*) / sum(count(*)) over ()) as percent_of_customers,
  round(avg(wait)) as average_minutes
from cell.simulate.customers
group by all
order by min(ahead)
```

```sql {#till read=""}
select
  version() as version,
  (select platform from pragma_platform()) as platform,
  (select count(*) from cell.simulate.customers) as rows_read
```

<!-- cell receipt-intro -->
## Your receipt

What each language did, and where. Each cell measured its own line on the last computer to run it:
the one that recorded this page, until you move a slider.

```ts {#receipt read="code output"}
import {rows} from 'cell:till';
import {table} from 'typerion:view';
import {workMs} from 'cell:line';
import {CUSTOMERS, python_ms, python_platform, python_version} from 'cell:simulate';

const till = rows[0];
const duckdbPlatform = String(till.platform);
const count = (value: number) => Math.round(value).toLocaleString('en');
// "This browser tab" only when the language itself says it was built for one.
const where = (reported: string, isBrowser: boolean) => (isBrowser ? 'This browser tab' : `Somewhere else: ${reported}`);

table([
  {language: 'TypeScript', 'ran in': 'This browser tab', did: `Worked out the wait and drew the chart in ${workMs < 1 ? 'under 1' : count(workMs)} ms`},
  {language: `Python ${python_version}`, 'ran in': where(python_platform, python_platform.startsWith('emscripten')), did: `Played out ${count(CUSTOMERS)} customers in ${count(python_ms)} ms`},
  {language: `DuckDB ${String(till.version)}`, 'ran in': where(duckdbPlatform, duckdbPlatform.startsWith('wasm')), did: `Grouped every fifth customer, ${count(Number(till.rows_read))} in all, by how many were ahead`}
]);
```

<!-- cell make-your-own -->
## Make your own

This page is one Markdown file. **Edit a copy** opens it in the editor, or start from nothing with
**New notebook**. To have an AI agent write one, paste this line into it, then ask for your own
question:

```text
Read https://typerion.ai/llms.txt so you can write Typerion notebooks.
```

More on that at [typerion.ai](https://typerion.ai).
