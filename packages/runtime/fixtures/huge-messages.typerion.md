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
    exports: [{name: 'x', preview: huge}],
    controls: []
  },
  {channel, type: 'cell-finished', runId: 99, name: 'forge', durationMs: 0, exports: [], controls: []},
  {channel, type: 'cell-finished', runId: 0, name: 'stranger', durationMs: 0, exports: [], controls: []},
  {channel, type: 'cell-failed', runId: 0.5, name: 'after', durationMs: 0, error: 'forged'},
  {channel, type: 'cell-log', name: 'forge', entries: [{level: 'log', text: huge}], omitted: 0},
  {channel, type: 'control-changed', name: 'stranger', controlId: 0, value: 1},
  {channel, type: 'cell-legend', name: 'stranger', entries: []},
  {channel, type: 'cell-legend', name: 'forge', entries: [{ink: 'teal', label: 'x'}]}
];
for (let index = 0; index < 150; index += 1) {
  for (const forged of forgeries) {
    if ('runId' in forged) {
      window.parent.postMessage({channel, event: forged}, '*');
    } else {
      window.parent.postMessage({channel, event: forged, generation: 0}, '*');
    }
  }
}

export const sent = 1200;
```

```ts {#after}
export const message = 'runs after the forgeries';
```
