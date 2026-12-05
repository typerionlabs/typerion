import type {RunLoading} from '#/schemas/messages.ts';

type EnginePhase = Extract<RunLoading, {readonly language: string}>;

/** Keeps preloading observable only while a run is waiting for the engine. */
export function createEngineLoading(language: 'Python' | 'R' | 'Lua') {
  const state: {
    phase: EnginePhase | undefined;
    hear: ((loading: RunLoading) => void) | undefined;
  } = {phase: undefined, hear: undefined};
  return {
    follow: (hear: (loading: RunLoading) => void): (() => void) => {
      state.hear = hear;
      if (state.phase !== undefined) {
        hear(state.phase);
      }
      return () => {
        state.hear = undefined;
      };
    },
    download: (): void => {
      state.phase = {phase: 'engine-download', language};
      state.hear?.(state.phase);
    },
    start: (): void => {
      state.phase = {phase: 'engine-start', language};
      state.hear?.(state.phase);
    },
    finish: (): void => {
      state.phase = undefined;
    }
  };
}
