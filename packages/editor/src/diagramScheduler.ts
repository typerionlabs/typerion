import type {ColorScheme} from '@typerionlabs/ui/palette';

import {computeDiagramKey} from '#/textTemplate.ts';
import type {DiagramDrawing, FilledDiagram, ShownDiagram} from '#/textTemplate.ts';

/*
 * Types.
 */

type Target = {readonly diagram: FilledDiagram; readonly theme: ColorScheme; readonly key: string};
type Slot = {
  wanted: Target;
  busy: boolean;
  completedKey: string | undefined;
  lastGood: DiagramDrawing | undefined;
  shown: ShownDiagram;
};

/*
 * Helpers.
 */

/** One in-flight drawing per position, with intermediate sources coalesced into the newest one. */
export function createDiagramScheduler(
  draw: (diagram: FilledDiagram, theme: ColorScheme) => Promise<DiagramDrawing>,
  publish: (shown: readonly ShownDiagram[]) => void
) {
  const state = {active: false, generation: 0, slots: [] as Slot[]};
  const emit = (): void => publish(state.slots.map(slot => slot.shown));
  const run = (slot: Slot): void => {
    if (!state.active || slot.busy) {
      return;
    }
    slot.busy = true;
    const target = slot.wanted;
    const generation = state.generation;
    const complete = (drawing: DiagramDrawing): void => {
      if (!state.active || generation !== state.generation || !state.slots.includes(slot)) {
        return;
      }
      const pending = 'problem' in drawing ? drawing.pending : undefined;
      slot.busy = pending !== undefined;
      if (target.key !== slot.wanted.key) {
        if (pending !== undefined) {
          void pending.then(complete);
        } else {
          run(slot);
        }
        return;
      }
      slot.completedKey = pending === undefined ? target.key : undefined;
      updateSlotDrawing(slot, drawing);
      emit();
      void pending?.then(complete);
    };
    void draw(target.diagram, target.theme)
      .catch(() => ({problem: 'This diagram can’t be drawn.'}))
      .then(complete);
  };
  return {
    start(): void {
      state.active = true;
    },
    stop(): void {
      state.active = false;
      state.generation += 1;
      state.slots = [];
    },
    update(diagrams: readonly FilledDiagram[], theme: ColorScheme): void {
      state.slots = diagrams.map((diagram, index) => {
        const wanted = {diagram, theme, key: `${theme}\n${computeDiagramKey(diagram)}`};
        const old = state.slots[index];
        if (old === undefined) {
          return {
            wanted,
            busy: false,
            completedKey: undefined,
            lastGood: undefined,
            shown: {drawing: undefined, isStale: false}
          };
        }
        if (old.wanted.key !== wanted.key) {
          old.wanted = wanted;
          old.shown = {drawing: old.lastGood, isStale: old.lastGood !== undefined};
        }
        return old;
      });
      emit();
      for (const slot of state.slots) {
        if (slot.completedKey !== slot.wanted.key) {
          run(slot);
        }
      }
    }
  };
}

/** @sideEffect Keeps the slot's last good image through a failed or still-pending edit. */
function updateSlotDrawing(slot: Slot, drawing: DiagramDrawing): void {
  if ('svg' in drawing) {
    slot.lastGood = drawing;
    slot.shown = {drawing, isStale: false};
    return;
  }
  if (slot.lastGood !== undefined) {
    slot.shown = {drawing: slot.lastGood, isStale: true, problem: drawing.problem};
    return;
  }
  slot.shown = {drawing, isStale: false};
}
