import {useState} from 'react';

/**
 * Keeps a dialog's request until `onExited`, while its logical close takes effect immediately.
 * Each new request gets a fresh key so reopening during exit starts a usable dialog.
 * @sideEffect Retains and releases the request in component state.
 */
export function useDialogPresence<T>(request: T | undefined): {
  request: T | undefined;
  isOpen: boolean;
  key: number;
  onExited: () => void;
} {
  const [presence, setPresence] = useState({active: request, retained: request, key: 0});
  if (presence.active !== request) {
    setPresence({
      active: request,
      retained: request === undefined ? presence.retained : request,
      key: request === undefined ? presence.key : presence.key + 1
    });
  }
  return {
    request: presence.retained,
    isOpen: request !== undefined,
    key: presence.key,
    onExited: () => {
      setPresence(current =>
        current.key === presence.key && current.active === undefined
          ? {...current, retained: undefined}
          : current
      );
    }
  };
}
