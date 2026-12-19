import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node18',
  outDir: 'build',
  banner: { js: '#!/usr/bin/env node' },
  deps: {
    neverBundle: ['commander', 'openapi-fetch'],
  },
  dts: false,
  clean: true,
  fixedExtension: false,
  sourcemap: false,
  minify: false,
  platform: 'node',
  outputOptions: {
    codeSplitting: false,
  },
});
