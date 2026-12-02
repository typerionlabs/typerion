import {createContext} from 'react';

/** Icons share their button's pending state without changing their SVG box or accessible name. */
export const ButtonPendingContext = createContext(false);
