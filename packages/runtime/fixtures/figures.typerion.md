---
typerion: 1
title: 'Figures'
summary: 'A cell shows one figure, a Vega-Lite chart or an SVG, which travels with its result.'
---

```ts {#rain}
import {chart} from 'typerion:view';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {
    values: [
      {day: 'Mon', rain: 3},
      {day: 'Tue', rain: 1.25},
      {day: 'Wed', rain: 4}
    ]
  },
  mark: 'bar',
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
});
```

```ts {#sketch}
import {svg} from 'typerion:view';

svg('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" data-ink="blue" /></svg>');
```

```ts {#twice}
import {chart, svg} from 'typerion:view';

svg('<svg viewBox="0 0 10 10"></svg>');
chart({$schema: 'https://vega.github.io/schema/vega-lite/v6.json', mark: 'point'});
```

```ts {#unschemed}
import {chart} from 'typerion:view';

chart({mark: 'point'} as never);
```
