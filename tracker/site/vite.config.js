import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const release = JSON.parse(readFileSync(resolve('release.json'), 'utf8'));

export default defineConfig({
  root: resolve('site'),
  base: './',
  plugins: [{
    name: 'nyx-release-labels',
    transformIndexHtml(html) {
      return html.replaceAll('__NYX_VERSION__', release.version).replaceAll('__NYX_APK__', release.apk);
    },
  }],
  build: { outDir: resolve('site-dist'), emptyOutDir: true }
});
