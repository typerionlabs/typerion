import '../src/index.css';
import {withThemeByClassName} from '@storybook/addon-themes';
import type {Preview, ReactRenderer} from '@storybook/react-vite';

/*
 * Config.
 */

const preview: Preview = {
  decorators: [
    withThemeByClassName<ReactRenderer>({themes: {light: 'light', dark: 'dark'}, defaultTheme: 'light'})
  ]
};

export default preview;
