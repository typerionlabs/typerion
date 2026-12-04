import {projectLuaValue} from '#/sandbox/lua/luaValueGraph.ts';
import {markCapability, readCapability} from '#/sandbox/lua/value-codec.js';
import {makeTransportPick, readTransportPick} from '#/sandbox/pickTransport.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import type {PickData} from '#/sandbox/pickValue.ts';

const PICK_KEY = '__typerion_pick';

export function createLuaPicks(own: (release: () => void, token: string) => void) {
  const known = new Map<string, PickData>();
  const transform = (root: unknown, direction: 'toLua' | 'fromLua'): unknown =>
    projectLuaValue(root, (part, visit) => {
      if (direction === 'toLua') {
        const pick = readTransportPick(part);
        if (pick !== undefined) {
          const id = crypto.randomUUID();
          known.set(id, pick);
          own(() => {
            known.delete(id);
          }, `p${id}`);
          const revived = revivePickData(pick);
          const fields = Object.fromEntries(
            Object.entries(revived).filter(([, member]) => typeof member !== 'function')
          );
          return {
            value: markCapability(
              {
                [PICK_KEY]: id,
                ...Object.fromEntries(Object.entries(fields).map(([key, member]) => [key, visit(member)]))
              },
              'pick'
            )
          };
        }
      } else if (readCapability(part) === 'pick' && PICK_KEY in part && typeof part[PICK_KEY] === 'string') {
        const pick = known.get(part[PICK_KEY]);
        if (pick !== undefined) {
          return {value: makeTransportPick(pick)};
        }
        throw new Error('The chart pick is no longer available.');
      }
      return undefined;
    });
  return {
    toLua: (value: unknown): unknown => transform(value, 'toLua'),
    fromLua: (value: unknown): unknown => transform(value, 'fromLua'),
    remember: (data: PickData): Record<string, unknown> =>
      transform(makeTransportPick(data), 'toLua') as Record<string, unknown>,
    update: (id: string, data: PickData): void => {
      known.set(id, data);
    },
    contains: (id: string, args: readonly unknown[]): boolean => {
      const data = known.get(id);
      if (data === undefined) {
        throw new Error('The chart pick is no longer available.');
      }
      const pick = revivePickData(data);
      if ('contains' in pick) {
        return (pick.contains as (...values: unknown[]) => boolean)(...args);
      }
      throw new Error('This chart pick has no range to test.');
    }
  };
}
