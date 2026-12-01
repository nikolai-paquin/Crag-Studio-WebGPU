import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// three.js stays the user's own copy (its WebGPU build and its shading language, 'three/webgpu' and 'three/tsl'),
// and @crag/core is its own package: neither is bundled in. The runtime budget is counted on the file this makes.
export default defineConfig({
  build: {
    target: 'es2022',
    lib: { entry: { index: resolve(__dirname, 'src/index.ts') }, formats: ['es'] },
    rollupOptions: { external: [/^three($|\/)/, /^@crag\/core($|\/)/], output: { minify: true } },
  },
});
