import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve('site'),
  base: './',
  build: { outDir: resolve('site-dist'), emptyOutDir: true }
});
