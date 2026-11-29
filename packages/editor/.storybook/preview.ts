import '../src/index.css';
import {withThemeByClassName} from '@storybook/addon-themes';
import type {Preview, ReactRenderer} from '@storybook/react-vite';
import {THEME_SCRIPT} from '@typerionlabs/ui';
import {createElement} from 'react';

/*
 * Constants.
 */

const themeScriptState = {hasRun: false};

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
    Story => {
      if (!themeScriptState.hasRun) {
        themeScriptState.hasRun = true;
        const script = document.createElement('script');
        script.textContent = THEME_SCRIPT;
        document.head.append(script);
      }
      return createElement(Story);
    },
    withThemeByClassName<ReactRenderer>({themes: {light: 'light', dark: 'dark'}, defaultTheme: 'light'})
  ]
};

export default preview;
