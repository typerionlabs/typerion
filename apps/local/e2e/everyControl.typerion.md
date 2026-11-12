---
typerion: 1
title: 'Every control'
summary: 'One of each control, a table and a chart a reader picks from.'
---

<!-- cell intro -->

Every control a notebook offers, so each is checked as a reader meets it.

```ts {#controls read="code output"}
import {
  button,
  choice,
  color,
  date,
  datetime,
  file,
  multiselect,
  number,
  play,
  slider,
  text,
  toggle
} from 'typerion:input';

export const speed = slider({label: 'Speed', min: 0, max: 30, value: 12, step: 0.5, unit: 'm/s'});
export const span = slider({label: 'Span', min: 0, max: 100, value: [20, 60], step: 1});
export const count = number({label: 'Count', value: 3, min: 0, max: 10, step: 1});
export const name = text({label: 'Name', value: 'milo', placeholder: 'A name'});
export const notes = text({label: 'Notes', value: '', lines: 3});
export const day = date({label: 'Day', value: '2026-03-13'});
export const days = date({label: 'Days', value: ['2026-03-01', '2026-03-13']});
export const when = datetime({label: 'When', value: '2026-03-13T09:00', timeZone: 'Europe/London'});
export const shade = color({label: 'Shade', value: '#4682b4'});
export const upload = file({label: 'Data', accept: ['.csv']});
export const clock = play({label: 'Clock', duration: 10});
export const planet = choice({label: 'Planet', options: ['Mercury', 'Venus', 'Earth'], value: 'Earth'});
export const moons = multiselect({
  label: 'Moons',
  options: ['Io', 'Europa', 'Titan', 'Triton'],
  value: ['Io']
});
export const isMetric = toggle({label: 'Metric', value: true});
export const presses = button({label: 'Go'});
```

```csv {#planets key=name}
name,moons
Mercury,0
Earth,1
Mars,2
```

```ts {#picked read="code output"}
import {rows} from 'cell:planets';
import {table} from 'typerion:view';

export const picked = table(rows, {select: 'many', key: 'name'});
```

```ts {#rain read="code output"}
import {chart} from 'typerion:view';

const spec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Rain on each day of a week',
  data: {
    values: [
      {day: 'Mon', rain: 2},
      {day: 'Tue', rain: 5},
      {day: 'Wed', rain: 1}
    ]
  },
  mark: 'bar',
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}},
  height: 200
} as const;

export const rain = chart(spec, {pick: 'x', label: 'Days'});
```

<!-- cell outro -->

The speed is ${cell.controls.speed} m/s.
