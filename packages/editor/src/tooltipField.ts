import {StateField} from '@codemirror/state';
import type {StateEffectType, Transaction} from '@codemirror/state';
import {showTooltip} from '@codemirror/view';
import type {Tooltip} from '@codemirror/view';

/*
 * Helpers.
 */

/**
 * A tooltip the editor holds open in its state: `set` opens or closes it, and through any other
 * transaction it becomes what `carry` makes of it.
 */
export function defineTooltipField<T>(options: {
  readonly set: StateEffectType<T | undefined>;
  readonly carry: (open: T, transaction: Transaction) => T | undefined;
  readonly show: (open: T) => Tooltip;
}): StateField<T | undefined> {
  const {set, carry, show} = options;
  return StateField.define<T | undefined>({
    create: () => undefined,
    update: (open, transaction) => {
      const effect = transaction.effects.findLast(candidate => candidate.is(set));
      if (effect !== undefined) {
        return effect.value;
      }
      return open === undefined ? undefined : carry(open, transaction);
    },
    provide: field => showTooltip.from(field, open => (open === undefined ? null : show(open)))
  });
}
