---
typerion: 1
title: 'Huge figure'
summary: "A figure past its kind's cap fails its cell in words, and a forged one never reaches the host."
---

```ts {#huge}
import {svg} from 'typerion:view';

svg(`<svg>${'x'.repeat(9_000_000)}</svg>`);
```

```ts {#forged}
const appOrigin = new URLSearchParams(location.search).get('parent') ?? '';
window.parent.postMessage(
  {
    channel: 'typerion-runtime',
    event: {
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 0,
      name: 'forged',
      durationMs: 0,
      exports: [],
      controls: [],
      display: {kind: 'svg', markup: `<svg>${'x'.repeat(9_000_000)}</svg>`}
    }
  },
  appOrigin
);

export const posted = true;
```
