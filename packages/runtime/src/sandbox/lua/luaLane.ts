import {createWorkerLane} from '#/sandbox/workerLane.ts';
import type {LaneEvents, PreloadLane} from '#/sandbox/workerLane.ts';

const SHARED_NAME_PATTERN = /^[^\p{Cc}]+$/u;

export function createLuaLane(events: LaneEvents): PreloadLane {
  return createWorkerLane(
    {
      startWorker: () =>
        new Worker(new URL('./luaWorker.ts', import.meta.url), {type: 'module', credentials: 'omit'}),
      disposal: 'terminate',
      languageName: 'Lua',
      sharedNamePattern: SHARED_NAME_PATTERN,
      packageEcosystem: undefined,
      preload: 'supported'
    },
    events
  );
}
