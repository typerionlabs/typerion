---
typerion: 1
title: "How long will I wait at the checkout?"
summary: "Drag the sliders, or change the code, and the answer follows."
---

```ts {#line read=""}
// Erlang's formula, from 1917, for customers who turn up at random: the average minutes in line.
export function checkout(perHour: number, open: number, minutesPerCustomer: number) {
  function waitMinutes(arrivals: number, working: number): number {
    const load = (arrivals * minutesPerCustomer) / 60;
    if (load >= working) {
      return Infinity;
    }
    let below = 0;
    let term = 1;
    for (let count = 0; count < working; count += 1) {
      below += term;
      term *= load / (count + 1);
    }
    const queued = (term * working) / (working - load);
    return ((queued / (below + queued)) * minutesPerCustomer) / (working - load);
  }

  function describe(minutes: number): string {
    if (!Number.isFinite(minutes)) {
      return 'a line that never stops growing';
    }
    return minutes < 1 ? 'under a minute' : `${Math.round(minutes)} minutes`;
  }

  const wait = waitMinutes(perHour, open);
  // Little's law: people at the checkout = arrivals per minute × minutes each spends there, paying included.
  const ahead = Math.round(((wait + minutesPerCustomer) * perHour) / 60);
  const waitText = describe(wait);
  const aheadText = ahead === 1 ? '1 person' : `${ahead} people`;
  const workingText = open === 1 ? 'one cashier' : `${open} cashiers`;
  const busier = waitMinutes(perHour + 1, open);
  const oneMore = waitMinutes(perHour, open + 1);
  // Whole clauses, so the sentence below still reads when the line never stops growing.
  const waitClause = Number.isFinite(wait) ? `you wait ${waitText} in line` : 'the line never stops growing';
  function describeBusier(): string {
    if (Number.isFinite(busier)) {
      return `makes it ${describe(busier)}`;
    }
    return Number.isFinite(wait) ? 'tips it into a line that never stops growing' : 'keeps it growing';
  }
  const busierClause = describeBusier();
  const oneMoreClause = Number.isFinite(oneMore) ? `makes it ${describe(oneMore)}` : 'still isn’t enough';
  function describeHeading(): string {
    if (!Number.isFinite(wait)) {
      return 'The line never stops growing';
    }
    return wait < 1 ? 'Almost no line, under a minute’s wait' : `${aheadText} ahead of you, ${waitText} in line`;
  }
  const curve = Array.from({length: 60}, (_, index) => ({perHour: index + 1, minutes: waitMinutes(index + 1, open)}));

  return {
    waitText, workingText, waitClause, busierClause, oneMoreClause,
    chart: {
      $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
      description: 'Average minutes in line against customers arriving per hour, for the cashiers working, with a dashed line at the chosen number of customers',
      title: {text: describeHeading(), subtitle: `With ${workingText} working`},
      height: 100,
      data: {values: curve.filter(point => point.minutes <= 60)},
      layer: [
        {mark: {type: 'line', clip: true}, encoding: {x: {field: 'perHour', type: 'quantitative', title: 'Customers per hour', scale: {domain: [0, 60]}}, y: {field: 'minutes', type: 'quantitative', title: 'Minutes in line', scale: {domain: [0, 60]}}}},
        {mark: {type: 'rule', strokeDash: [4, 4]}, encoding: {x: {datum: perHour}}}
      ]
    }
  };
}
```

```ts {#register read="code output"}
import {slider} from 'typerion:input';
import {chart} from 'typerion:view';
import {checkout} from 'cell:line';

// Minutes at the register per customer.
// Try 1.8, twelve seconds faster.
export const MINUTES_PER_CUSTOMER = 2;
export const arriving = slider({
  label: 'Customers arriving per hour',
  min: 5, max: 60, value: 27, step: 1
});
export const cashiers = slider({
  label: 'Cashiers working',
  min: 1, max: 4, value: 1, step: 1
});
export const answer = checkout(
  arriving.get(), cashiers.get(),
  MINUTES_PER_CUSTOMER
);
export const waitText = answer.waitText;
chart(answer.chart);
```

<!-- cell answer -->
With ${cell.register.arriving} customers arriving an hour and ${cell.register.answer.workingText} working,
${cell.register.answer.waitClause}. One more customer an hour ${cell.register.answer.busierClause}, and one more cashier
${cell.register.answer.oneMoreClause}.

`MINUTES_PER_CUSTOMER` above is code. Choose **Edit a copy**, change it to `1.8`, twelve seconds faster
at the register, and press ⌘ Enter (Ctrl Enter on Windows and Linux). The wait drops from 18 minutes to
8.

<!-- cell further -->
Further down: [checking the formula](#checking-the-formula), [your wait is the line you
find](#your-wait-is-the-line-you-find) and [make your own](#make-your-own).

<!-- cell python-intro -->
## Checking the formula

Agner Erlang worked it out in 1917 for telephone exchanges, and it still sizes call centres and web
servers. Python checks it by playing out 300,000 customers one at a time.

```python {#simulate read="code output"}
import heapq
import random

# Import the first cell's sliders as numbers, so this run follows your changes.
from cell.register import arriving, cashiers, MINUTES_PER_CUSTOMER, waitText
from typerion.view import table

# Near a full checkout, the average settles only after hundreds of thousands of customers.
CUSTOMERS = 300_000
# Every fifth customer is plenty for SQL.
KEEP_EVERY = 5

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

table([
    {'from': 'Erlang’s formula', 'average wait': waitText},
    {'from': f'{CUSTOMERS:,} simulated customers', 'average wait': f'{total_wait / CUSTOMERS:.1f} minutes'},
])

__all__ = ['customers']
```

<!-- cell sql-intro -->
## Your wait is the line you find

The average hides who waited. Grouped by how many people they found ahead, the same customers tell
you.

```sql {#by-line read="code output"}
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
-- Read the Python cell's sampled customers, so these groups follow the same run.
from cell.simulate.customers
group by all
order by min(ahead)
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
