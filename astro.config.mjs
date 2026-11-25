import { defineConfig } from 'astro/config';
import yaml from '@rollup/plugin-yaml';

// La page vit sous margueritesaphir.com/the-legacy-circle/ : tout le site est construit dans ce sous-dossier.
export default defineConfig({
  site: 'https://margueritesaphir.com',
  base: '/the-legacy-circle',
  outDir: './dist/the-legacy-circle',
  trailingSlash: 'always',
  build: { format: 'directory' },
  vite: { plugins: [yaml()] },
});
