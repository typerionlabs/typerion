---
typerion: 1
title: 'Controls'
summary: 'The host draws the controls a cell makes, and its moves and ticks run the cells that read them.'
---

```ts {#knobs}
import {choice, play, slider} from 'typerion:input';

export const temperature = slider({min: 0, max: 100, value: 20, unit: 'K'});
export const mode = choice({options: ['a', 'b'], value: 'a', label: 'Mode'});
export const clock = play({duration: 10});
```

```ts {#reader}
import {clock, temperature} from 'cell:knobs';

export const reading = temperature.get();
export const seconds = clock.get();
```

```ts {#chart}
import {seconds} from 'cell:reader';

export const drawnAt = seconds;
```

```ts {#forger}
const channel = 'typerion-runtime';
setTimeout(() => {
  for (const [controlId, value] of [
    [5, 1],
    [0, 'loud'],
    [0, 1000],
    [1, 'c']
  ]) {
    window.parent.postMessage(
      {
        channel,
        generation: 0,
        event: {
          channel,
          type: 'control-changed',
          name: 'knobs',
          controlId,
          value
        }
      },
      '*'
    );
  }
});
```

```ts {#picker}
import {mode} from 'cell:knobs';

setTimeout(() => mode.set('b'));
```
