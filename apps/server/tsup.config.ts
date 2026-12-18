import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/storage-check.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  // Bundle the workspace package (it ships TypeScript source); keep real npm deps external.
  noExternal: ['@lockheart/shared'],
});
