/** Lets a fixture release an asynchronous boundary without a clock. */
export function createBarrier<Value>(): {
  readonly promise: Promise<Value>;
  readonly resolve: (value: Value) => void;
} {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>(settle => {
    resolve = settle;
  });
  return {promise, resolve};
}
