import '../src/index.css';
import {withThemeByClassName} from '@storybook/addon-themes';
import type {Preview, ReactRenderer} from '@storybook/react-vite';

/*
 * Config.
 */

const preview: Preview = {
  parameters: {
    options: {
      storySort: {method: 'alphabetical', order: ['UI', 'Editor'], includeNames: false}
    }
  },
  decorators: [
    withThemeByClassName<ReactRenderer>({themes: {light: 'light', dark: 'dark'}, defaultTheme: 'light'})
  ]
};

export default preview;
