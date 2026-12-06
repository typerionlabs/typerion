/** @sideEffect Moves `from`'s entry in `records` to `to`, as a renamed cell's. */
export function moveRecord<Value>(records: Map<string, Value>, from: string, to: string): void {
  if (!records.has(from)) {
    return;
  }
  records.set(to, records.get(from) as Value);
  records.delete(from);
}

/** @sideEffect Puts `to` in `names` in place of `from`, as a renamed cell's. */
export function moveMember(names: Set<string>, from: string, to: string): void {
  if (names.delete(from)) {
    names.add(to);
  }
}
