import type * as VimBindings from '#/vimBindings.ts';
import type * as VimRegister from '#/vimRegister.ts';

/*
 * Types.
 */

export type VimModules = {
  readonly bindings: typeof VimBindings;
  readonly register: typeof VimRegister;
};

export type VimTurnOwner = {
  register: VimModules['register'] | undefined;
  onTurn: (() => void) | undefined;
};

/*
 * Constants.
 */

const vimLoad: {
  modules: VimModules | undefined;
  pending: Promise<VimModules> | undefined;
} = {modules: undefined, pending: undefined};

const VIM_REGISTER_ORDER: VimTurnOwner[] = [];
const VIM_IDLE_WAITERS = new Set<() => void>();

/** @sideEffect Loads the native keys and their shared register once for the page. */
export function loadVim(): Promise<VimModules> {
  vimLoad.pending ??= Promise.all([import('#/vimBindings.ts'), import('#/vimRegister.ts')]).then(
    ([bindings, register]) => {
      const modules = {bindings, register};
      vimLoad.modules = modules;
      return modules;
    }
  );
  return vimLoad.pending;
}

/*
 * Helpers.
 */

export function readVim(): VimModules | undefined {
  return vimLoad.modules;
}

/**
 * Native commands must not overtake accepted grid commands while their register is loading.
 * @sideEffect Loads Vim and waits for the current shared-register input to finish.
 */
export async function loadEditorVim(): Promise<VimModules['bindings']> {
  const modules = await loadVim();
  if (VIM_REGISTER_ORDER.length > 0) {
    await new Promise<void>(resolve => {
      VIM_IDLE_WAITERS.add(resolve);
    });
  }
  return modules.bindings;
}

/** @sideEffect Appends one owner's captured register input. */
export function enqueueVimRegisterTurn(owner: VimTurnOwner): void {
  VIM_REGISTER_ORDER.push(owner);
}

export function checkOwnsVimRegisterTurn(owner: VimTurnOwner): boolean {
  return VIM_REGISTER_ORDER[0] === owner;
}

/** @sideEffect Advances register input after its owner has finished. */
export function completeVimRegisterTurn(owner: VimTurnOwner): void {
  if (!checkOwnsVimRegisterTurn(owner)) {
    throw new Error('Vim register input changed owners before its command finished.');
  }
  VIM_REGISTER_ORDER.shift();
  wakeNextVimRegisterTurn(owner);
}

/** @sideEffect Drops one owner's register input and wakes the next owner. */
export function discardVimRegisterTurns(owner: VimTurnOwner): void {
  const wasHead = checkOwnsVimRegisterTurn(owner);
  let retained = 0;
  for (const pending of VIM_REGISTER_ORDER) {
    if (pending !== owner) {
      VIM_REGISTER_ORDER[retained] = pending;
      retained += 1;
    }
  }
  VIM_REGISTER_ORDER.length = retained;
  if (wasHead) {
    wakeNextVimRegisterTurn(owner);
  }
}

/** @sideEffect Wakes the next owner or releases native editors when the queue is empty. */
function wakeNextVimRegisterTurn(previous: VimTurnOwner): void {
  const next = VIM_REGISTER_ORDER[0];
  if (next !== undefined) {
    if (next !== previous && next.register !== undefined) {
      next.onTurn?.();
    }
    return;
  }
  for (const resolve of VIM_IDLE_WAITERS) {
    resolve();
  }
  VIM_IDLE_WAITERS.clear();
}
