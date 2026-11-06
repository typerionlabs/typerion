import {pandacss} from '@pandacss/vite';
import babel from '@rolldown/plugin-babel';
import {tanstackStart} from '@tanstack/react-start/plugin/vite';
import react, {reactCompilerPreset} from '@vitejs/plugin-react';
import {defineConfig} from 'vite-plus';

/*
 * Config.
 */

export default defineConfig({
  server: {
    port: 3000
  },
  plugins: [
    pandacss(),
    tanstackStart(),
    // React's plugin comes after Start's.
    react(),
    babel({presets: [reactCompilerPreset()]})
  ]
});
