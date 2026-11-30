/** Keeps retirement-only storage and notification work outside ordinary reader loading.
 * @sideEffect Seals and deletes history, then notifies browser subscribers after commit.
 */
export async function clearBrowserHistory(
  ids: readonly string[],
  write: (work: (history: IDBObjectStore) => void) => Promise<void>,
  sealPrefix: string,
  channelName: string
): Promise<void> {
  await write(history => {
    for (const id of ids) {
      history.delete(IDBKeyRange.bound([id], [id, []]));
      // Outside the source range, a content-free seal fences writers that resume after this wipe.
      history.put(true, `${sealPrefix}${id}`);
    }
  });
  try {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage(ids);
    channel.close();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`Other tabs couldn't be told of a change: ${message}`);
  }
}
