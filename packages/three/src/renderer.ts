// The renderer: three's WebGPU one, and only on WebGPU. Left to itself three's renderer draws with WebGL 2 where a
// browser has no WebGPU; this library does not, so the browser is asked first and the answer checked after.
import * as THREE from 'three/webgpu';

export interface RendererOptions { canvas?: HTMLCanvasElement; antialias?: boolean; alpha?: boolean }

/** A WebGPU renderer, ready to draw. Gives null where WebGPU is not available; it never throws for that. */
export async function createRenderer(options: RendererOptions = {}): Promise<THREE.WebGPURenderer | null> {
  try {
    const gpu = (globalThis.navigator as { gpu?: { requestAdapter(o?: object): Promise<unknown> } } | undefined)?.gpu;
    if (!gpu || !(await gpu.requestAdapter({ powerPreference: 'high-performance' }))) return null;
    const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', ...options });
    await renderer.init();
    if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) { renderer.dispose(); return null; }
    return renderer;
  } catch {
    return null;
  }
}

/** Waits until the graphics card has finished everything handed to it so far: for timing a frame truly. */
export const finished = (renderer: THREE.WebGPURenderer): Promise<void> => (renderer.backend as unknown as { device: { queue: { onSubmittedWorkDone(): Promise<void> } } }).device.queue.onSubmittedWorkDone();
