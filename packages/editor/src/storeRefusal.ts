/**
 * A store's refusal to keep a notebook, in words fit to show the person who asked. A caller that creates
 * at a chosen id must be ready for it.
 */
export class StoreRefusal extends Error {
  override readonly name = 'StoreRefusal';
}
