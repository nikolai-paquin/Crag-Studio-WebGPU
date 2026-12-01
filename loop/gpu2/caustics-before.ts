// Caustics: the moving net of bright lines the sun throws on anything under water.
//
// A wavy surface bends the sun's rays, so the light that would have fallen evenly on the bed is gathered in some
// places and thinned in others. If the surface's height is h, a ray that would have landed at p lands at about
// p + c * grad(h), with c growing with the depth; the light at a place is then one over the area that map stretches
// a small patch to, which is the determinant of (1 + c * the second derivatives of h). Where it comes to nothing the
// rays cross and the bed is brightest: those are the lines. (The geometric optics is as old as the subject; for
// graphics see M. Watt, "Light-water interaction using backward beam tracing", SIGGRAPH 1990.) Here h is a handful
// of sine waves, whose second derivatives are sums of the same sines, so nothing is traced: a small picture of the
// brightness is worked out on the CPU each frame and thrown by a spot light, as a slide is by a projector. Whatever
// the light falls on takes the pattern, with no change to any material.
import * as THREE from 'three/webgpu';

export interface CausticsOptions {
  /** The side of the picture, pixels (default 256). */
  size?: number;
  /** How wide the ground the light covers is, metres (default 40), and how far apart the water's waves are (default 1.6). */
  across?: number; wave?: number;
  /** How strong the light is (default 3), its colour, and how sharp the lines are, 0 to 1 (default 0.6). */
  strength?: number; colour?: THREE.ColorRepresentation; sharp?: number;
}

export interface Caustics {
  /** The light: add it and its target to the scene. It shines straight down on `target`. */
  light: THREE.SpotLight;
  /** Moves the water on to time `t`, seconds, with the light's middle at (x, z) on the ground, so that the pattern
   * stays where it is on the ground as the light is moved about. `scale` makes the whole of it larger or smaller
   * (the ground it covers and the water's waves alike): the studio sizes it to the rock on show. */
  update(t: number, x?: number, y?: number, z?: number, scale?: number): void;
  dispose(): void;
}

// (each wave: its direction as a turn, its length as a multiple of `wave`, its height, its speed)
const WAVES = [[0.2, 1, 1, 0.9], [1.9, 0.62, 0.7, 1.3], [3.3, 1.7, 1.2, 0.6], [4.6, 0.41, 0.45, 1.7], [5.5, 2.6, 1.1, 0.4], [2.6, 0.83, 0.6, 1.1]];

export function createCaustics(options: CausticsOptions = {}): Caustics {
  const N = options.size ?? 256, across = options.across ?? 40, wave = options.wave ?? 1.6, sharp = options.sharp ?? 0.6;
  const data = new Uint8Array(N * N * 4).fill(255), map = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter; map.colorSpace = THREE.NoColorSpace; map.needsUpdate = true;
  // (the light stands three times as high as its pool is wide, so its rays are near enough upright)
  const high = 3 * across, light = new THREE.SpotLight(options.colour ?? 0xdffcf4, options.strength ?? 3, 0, Math.atan(0.5 * across / high), 0.35, 0);
  light.map = map; light.castShadow = true; light.shadow.mapSize.setScalar(1024); light.shadow.bias = -0.0005; light.shadow.normalBias = 0.03;
  const W = WAVES.length, sx = new Float32Array(W * N), cx = new Float32Array(W * N), sz = new Float32Array(W * N), cz = new Float32Array(W * N);
  const kx = WAVES.map(([turn, len]) => (Math.cos(turn) * 2 * Math.PI) / (len * wave)), kz = WAVES.map(([turn, len]) => (Math.sin(turn) * 2 * Math.PI) / (len * wave));
  // (how far a ray is thrown sideways for each unit of slope: set so that the lines are there but not everywhere)
  const c = (0.3 + 0.5 * sharp) * wave * wave * 0.024, amp = WAVES.map(([, len, tall]) => tall * len * len);
  const update = (t: number, x = 0, y = 0, z = 0, scale = 1) => {
    // (a little off upright, so the light has a way up that does not change as it is moved)
    const up = high * scale, shade = light.shadow.camera;
    light.position.set(x, y + up, z + 0.02 * up); light.target.position.set(x, y, z);
    // (its shadows are measured only between the light's half height and a little under the ground, so that they
    // are fine enough from so far up)
    if (shade.near !== 0.5 * up) { shade.near = 0.5 * up; shade.far = 1.5 * up; shade.updateProjectionMatrix(); }
    const cell = across / N;
    for (let w = 0; w < W; w++) for (let i = 0; i < N; i++) {
      // (the picture's first column is the light's left, which is the ground's +x; its rows run with the ground's -z)
      const px = x / scale - (i + 0.5 - N / 2) * cell, pz = z / scale + (i + 0.5 - N / 2) * cell, a = kx[w] * px + WAVES[w][3] * t, b = kz[w] * pz;
      sx[w * N + i] = Math.sin(a); cx[w * N + i] = Math.cos(a); sz[w * N + i] = Math.sin(b); cz[w * N + i] = Math.cos(b);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let hxx = 0, hzz = 0, hxz = 0;
      for (let w = 0; w < W; w++) { const s = (sx[w * N + i] * cz[w * N + j] + cx[w * N + i] * sz[w * N + j]) * amp[w]; hxx -= s * kx[w] * kx[w]; hzz -= s * kz[w] * kz[w]; hxz -= s * kx[w] * kz[w]; }
      const det = (1 + c * hxx) * (1 + c * hzz) - c * c * hxz * hxz, v = Math.min(255, 255 * (0.1 + 0.3 / ((det < 0 ? -det : det) + 0.22)));
      const o = (j * N + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
    }
    map.needsUpdate = true;
  };
  update(0);
  return { light, update, dispose() { map.dispose(); light.dispose(); } };
}
