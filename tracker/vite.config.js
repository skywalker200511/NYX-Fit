import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';

function sableOfflineApp() {
  let config;
  return {
    name: 'sable-offline-app',
    apply: 'build',
    configResolved(value) { config = value; },
    closeBundle() {
      const output = resolve(config.root, config.build.outDir);
      const walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        return entry.isDirectory() ? walk(path) : [path];
      });
      const files = walk(output).filter((path) => !path.endsWith('sw.js')).sort();
      const template = readFileSync(resolve(config.root, 'scripts/sw-template.js'), 'utf8');
      const hash = createHash('sha256').update(template);
      files.forEach((path) => hash.update(relative(output, path)).update(readFileSync(path)));
      const paths = files.map((path) => './' + relative(output, path).replaceAll('\\', '/'));
      writeFileSync(join(output, 'sw.js'), template
        .replace('__SABLE_VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__SABLE_PRECACHE__', JSON.stringify(paths)));
    }
  };
}

export default defineConfig({ base: './', plugins: [sableOfflineApp()] });
