---
typerion: 1
title: 'Message flood'
summary: 'A flood of messages from a cell is cut off at a rate the host can read.'
---

```ts {#flood}
const forged = {
  channel: 'typerion-runtime',
  event: {
    channel: 'typerion-runtime',
    type: 'uncaught',
    error: 'forged'
  }
};
for (let index = 0; index < 20_000; index += 1) {
  window.parent.postMessage(forged, '*');
}

export const sent = 20_000;
```
