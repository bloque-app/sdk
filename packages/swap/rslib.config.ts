import { defineConfig } from '@rslib/core';

const source = {
  entry: { index: './src/index.ts', rutent: './src/rutent/index.ts' },
};

export default defineConfig({
  lib: [
    {
      format: 'esm',
      source,
      syntax: ['node 22'],
      output: {
        minify: true,
      },
      dts: true,
    },
    {
      format: 'cjs',
      source,
      syntax: ['node 22'],
      output: {
        minify: true,
      },
    },
  ],
});
