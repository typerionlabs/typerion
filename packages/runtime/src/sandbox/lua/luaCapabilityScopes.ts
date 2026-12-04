import type {LaneInput} from '#/sandbox/workerLane.ts';

type Scope = {
  readonly generation: number;
  readonly fileOwner: string;
  readonly dependencies: ReadonlySet<Scope>;
  readonly release: Set<{readonly run: () => void | Promise<void>; readonly token?: string}>;
};

export function createLuaCapabilityScopes(readLive: () => Promise<ReadonlySet<string>>) {
  const roots = new Map<string, Scope>();
  const scopes = new Set<Scope>();
  const state: {active?: Scope} = {};

  async function sweep(): Promise<void> {
    const reachable = new Set<Scope>();
    const pending = [...roots.values()];
    if (state.active !== undefined) {
      pending.push(state.active);
    }
    const mark = (): void => {
      while (pending.length > 0) {
        const scope = pending.pop()!;
        if (reachable.has(scope)) {
          continue;
        }
        reachable.add(scope);
        pending.push(...scope.dependencies);
      }
    };
    mark();
    if ([...scopes].some(scope => !reachable.has(scope))) {
      const live = await readLive();
      for (const scope of scopes) {
        if ([...scope.release].some(resource => resource.token !== undefined && live.has(resource.token))) {
          pending.push(scope);
        }
      }
      mark();
    }
    for (const scope of scopes) {
      if (!reachable.has(scope)) {
        for (const resource of scope.release) {
          await resource.run();
        }
        scopes.delete(scope);
      }
    }
  }

  return {
    begin: (generation: number, fileOwner: string, inputs: Readonly<Record<string, LaneInput>>): void => {
      if (state.active !== undefined) {
        throw new Error('A Lua capability scope is already active.');
      }
      const dependencies = new Set<Scope>();
      for (const input of Object.values(inputs)) {
        if (input.language === 'lua' && input.modulePath !== undefined) {
          const dependency = roots.get(input.modulePath);
          if (dependency !== undefined) {
            dependencies.add(dependency);
          }
        }
      }
      const scope: Scope = {generation, fileOwner, dependencies, release: new Set()};
      scopes.add(scope);
      state.active = scope;
    },
    own: (release: () => void | Promise<void>, token?: string): void => {
      if (state.active === undefined) {
        throw new Error('A Lua capability needs its running cell.');
      }
      state.active.release.add({run: release, token});
    },
    fileOwners: (): readonly string[] => [...scopes].map(scope => scope.fileOwner),
    commit: async (modulePath: string): Promise<void> => {
      if (state.active === undefined) {
        throw new Error('A Lua capability scope is not active.');
      }
      roots.set(modulePath, state.active);
      state.active = undefined;
      await sweep();
    },
    abort: async (): Promise<void> => {
      state.active = undefined;
      await sweep();
    },
    drop: async (modulePath: string, generation: number): Promise<void> => {
      if (roots.get(modulePath)?.generation === generation) {
        roots.delete(modulePath);
        await sweep();
      }
    }
  };
}
