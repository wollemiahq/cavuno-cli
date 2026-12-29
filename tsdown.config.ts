import { defineConfig } from 'tsdown';

import { readFileSync } from 'node:fs';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node18',
  outDir: 'build',
  banner: { js: '#!/usr/bin/env node' },
  define: {
    __CLI_VERSION__: JSON.stringify(pkg.version),
  },
  deps: {
    neverBundle: ['commander', 'openapi-fetch'],
  },
  dts: false,
  clean: true,
  fixedExtension: false,
  sourcemap: false,
  minify: true,
  platform: 'node',
  outputOptions: {
    codeSplitting: false,
  },
});
