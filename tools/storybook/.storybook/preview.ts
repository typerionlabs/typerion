import type {Preview} from '@storybook/react-vite';

const preview: Preview = {
  parameters: {
    options: {
      storySort: {method: 'alphabetical', order: ['UI', 'Editor'], includeNames: false}
    }
  }
};

export default preview;
