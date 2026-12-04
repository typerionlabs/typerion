import type {CellLanguage} from '@typerionlabs/format/languages';

/** Languages whose authored source the article can display without mounting an editor. */
export type ReadCodeLanguage = CellLanguage | 'html' | 'css';
