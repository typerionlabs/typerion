---
typerion: 1
title: 'Forged keys'
summary: 'Forged messages with fields made up each time log a few problems, not one for every field.'
---

```ts {#forge}
const channel = 'typerion-runtime';
for (let index = 0; index < 500; index += 1) {
  window.parent.postMessage(
    {
      channel,
      generation: 0,
      event: {
        channel,
        type: 'cell-log',
        name: 'forge',
        entries: [],
        omitted: 0,
        [`field${index}`]: index
      }
    },
    '*'
  );
  window.parent.postMessage({channel, event: {channel, type: `made-up-${index}`}}, '*');
}

export const sent = 1000;
```
