import type {TypeScriptImport} from '@typerionlabs/format/cells';

import type {CapturedGraph, CapturedModuleContext} from '#/lib/capturedGraph.ts';
import {BUILT_IN_EXPORTS} from '#/sandbox/builtInModules.ts';
import {computeForwardingModuleSource} from '#/sandbox/cellModules.ts';

/*
 * Types.
 */

export type CapturedModules = {
  /** @sideEffect Creates missing auxiliary module URLs. */
  readonly readModuleUrl: (moduleSpecifier: string) => string;
  /** @sideEffect Revokes affected cached module URLs. */
  readonly invalidate: (moduleSpecifier: string) => void;
  /** @sideEffect Prunes URLs and replaces captured adjacency. */
  readonly retain: (retained: CapturedGraph) => void;
  /** @sideEffect Revokes every cached auxiliary URL. */
  readonly dispose: () => void;
};

/*
 * Captured auxiliary modules.
 */

export function createCapturedModules(
  graph: CapturedGraph,
  moduleUrlByCell: ReadonlyMap<string, string>,
  importsByModule: ReadonlyMap<string, readonly TypeScriptImport[]>,
  urls: {
    readonly create: (source: string, moduleSpecifier: string) => string;
    readonly revoke: (url: string) => void;
  }
): CapturedModules {
  const cached = new Map<string, string>();

  function readExisting(name: string): string | undefined {
    if (graph.bindingModules.has(name)) {
      throw new Error(`SDK binding \`${name}\` requires a real cell run.`);
    }
    if (graph.names.has(name)) {
      const url = moduleUrlByCell.get(name);
      if (url === undefined) {
        const label = graph.labelByCell.get(name) ?? name;
        throw new Error(`\`${label}\` hasn't run, so this captured module can't read it.`);
      }
      return url;
    }
    return cached.get(name);
  }

  type Frame = {
    readonly name: string;
    readonly imports: readonly TypeScriptImport[];
    readonly context: CapturedModuleContext;
    readonly moduleUrlByImport: Map<string, string>;
    nextImport: number;
  };

  function createFrame(name: string): Frame {
    if (!graph.modules.has(name)) {
      throw new Error(`Captured module \`${name}\` is unavailable.`);
    }
    const imports = importsByModule.get(name);
    if (imports === undefined) {
      throw new Error(`Captured module \`${name}\` has no validated imports.`);
    }
    return {
      name,
      imports,
      context: graph.contextByModule.get(name) ?? graph.rootContext,
      moduleUrlByImport: new Map(),
      nextImport: 0
    };
  }

  function resolveImport(specifier: string, context: CapturedModuleContext): string | undefined {
    if (
      Object.hasOwn(BUILT_IN_EXPORTS, specifier) ||
      context.moduleByBuiltIn.has(specifier) ||
      context.builtInByModule.has(specifier)
    ) {
      throw new Error(`SDK import \`${specifier}\` requires a real cell run.`);
    }
    return context.moduleByImport.get(specifier);
  }

  function cacheModule(frame: Frame): void {
    const module = graph.modules.get(frame.name)!;
    const source = computeForwardingModuleSource({
      moduleName: frame.name,
      javascript: module.javascript,
      imports: frame.imports,
      moduleUrlByImport: frame.moduleUrlByImport,
      moduleUrlByPackage: frame.context.moduleUrlByPackage
    });
    cached.set(frame.name, urls.create(source, frame.name));
  }

  function readModuleUrl(moduleSpecifier: string): string {
    const existing = readExisting(moduleSpecifier);
    if (existing !== undefined) {
      return existing;
    }

    const active = new Set([moduleSpecifier]);
    const pending: Frame[] = [createFrame(moduleSpecifier)];
    while (pending.length > 0) {
      const frame = pending.at(-1)!;
      const entry = frame.imports[frame.nextImport];
      if (entry === undefined) {
        cacheModule(frame);
        active.delete(frame.name);
        pending.pop();
        continue;
      }
      const target = resolveImport(entry.specifier, frame.context);
      if (target === undefined) {
        frame.nextImport += 1;
        continue;
      }
      const url = readExisting(target);
      if (url !== undefined) {
        frame.moduleUrlByImport.set(entry.specifier, url);
        frame.nextImport += 1;
        continue;
      }
      if (active.has(target)) {
        throw new Error('The captured notebook import graph contains a dependency cycle.');
      }
      const child = createFrame(target);
      active.add(target);
      pending.push(child);
    }
    return cached.get(moduleSpecifier)!;
  }

  function invalidate(moduleSpecifier: string): void {
    const reached = new Set<string>();
    const pending = [moduleSpecifier];
    while (pending.length > 0) {
      const name = pending.pop()!;
      if (reached.has(name)) {
        continue;
      }
      reached.add(name);
      const url = cached.get(name);
      if (url !== undefined) {
        cached.delete(name);
        urls.revoke(url);
      }
      for (const dependent of graph.dependentsByModule.get(name) ?? []) {
        pending.push(dependent);
      }
    }
  }

  function retain(retained: CapturedGraph): void {
    for (const [name, url] of cached) {
      if (!retained.modules.has(name)) {
        cached.delete(name);
        urls.revoke(url);
      }
    }
    graph = retained;
  }

  function dispose(): void {
    for (const url of cached.values()) {
      urls.revoke(url);
    }
    cached.clear();
  }

  return {readModuleUrl, invalidate, retain, dispose};
}
