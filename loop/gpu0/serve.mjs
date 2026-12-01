// M0 trials (throwaway): a vite server for the trial pages in loop/gpu0/web, reading the packages from source as the
// studio does. Started and stopped by each trial script; nothing is left running.
import { createServer } from 'vite'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export async function serve(port = 5291) {
  const server = await createServer({
    configFile: false, root: resolve(root, 'loop/gpu0/web'), logLevel: 'warn',
    define: { __ROOT__: JSON.stringify(root) },
    resolve: { alias: { '@crag/core': resolve(root, 'packages/core/src/index.ts'), '@crag/three': resolve(root, 'packages/three/src/index.ts'),
      // (the adapter as it was on WebGL, copied out of `main` into loop/gpu1/webgl-ref: the reference the port is laid beside)
      '@crag/three-gl': resolve(root, 'loop/gpu1/webgl-ref/index.ts') } },
    server: { port, strictPort: true, fs: { allow: [root] } },
    optimizeDeps: { include: ['three', 'three/webgpu', 'three/tsl', 'three/examples/jsm/environments/RoomEnvironment.js'] },
    cacheDir: resolve(root, 'loop/gpu0/.vite'),
  })
  await server.listen()
  return { url: `http://localhost:${port}`, close: () => server.close() }
}
export const GPU = { channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }
export const SOFT = { channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }
