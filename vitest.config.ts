import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Adapted from Foliage's vitest.config.ts (same author, MIT).
const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// Tests read the packages from source, as the studio does.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@crag\/core$/, replacement: src('packages/core/src/index.ts') },
      { find: /^@crag\/export$/, replacement: src('packages/export/src/index.ts') },
    ],
  },
  test: { include: ['packages/*/test/**/*.test.{ts,mjs}', 'apps/*/test/**/*.test.ts', 'scripts/test/**/*.test.mjs'], environment: 'node',
    // (a full build bakes maps: the default five seconds is passed when the machine is busy. The allowance is for the
    // harness; how long a rock takes to build has a check of its own in the gate)
    testTimeout: 300000 },
});
