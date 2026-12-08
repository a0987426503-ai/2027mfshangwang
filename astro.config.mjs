import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import { getSiteOrigin } from './src/lib/site-origin.ts';

export default defineConfig({
  site: getSiteOrigin(),
  output: 'static',
  trailingSlash: 'always',
  build: {
    format: 'directory',
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
