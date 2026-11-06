---
typerion: 1
title: 'Huge messages'
summary: "Messages a cell forges, huge or for runs and cells the host didn't start, change nothing."
---

```ts {#forge}
const huge = 'x'.repeat(100_000);
const channel = 'typerion-runtime';
const forgeries = [
  {
    channel,
    type: 'cell-finished',
    runId: 0,
    name: 'forge',
    durationMs: 0,
    exports: [{name: 'x', preview: huge}]
  },
  {channel, type: 'cell-finished', runId: 99, name: 'forge', durationMs: 0, exports: []},
  {channel, type: 'cell-finished', runId: 0, name: 'stranger', durationMs: 0, exports: []},
  {channel, type: 'cell-failed', runId: 0.5, name: 'after', durationMs: 0, error: 'forged'}
];
for (let index = 0; index < 150; index += 1) {
  for (const forged of forgeries) {
    window.parent.postMessage(forged, '*');
  }
}

export const sent = 600;
```

```ts {#after}
export const message = 'runs after the forgeries';
```
