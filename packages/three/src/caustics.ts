// Caustics: the moving net of bright lines the sun throws on anything under water.
//
// A wavy surface bends the sun's rays, so the light that would have fallen evenly on the bed is gathered in some
// places and thinned in others. If the surface's height is h, a ray that would have landed at p lands at about
// p + c * grad(h), with c growing with the depth; the light at a place is then one over the area that map stretches
// a small patch to, which is the determinant of (1 + c * the second derivatives of h). Where it comes to nothing the
// rays cross and the bed is brightest: those are the lines. (The geometric optics is as old as the subject; for
// graphics see M. Watt, "Light-water interaction using backward beam tracing", SIGGRAPH 1990.) Here h is a handful
// of sine waves, whose second derivatives are sums of the same sines, so nothing is traced: the brightness is a
// short sum, thrown by a spot light, as a slide is by a projector. Whatever the light falls on takes the pattern,
// with no change to any material.
//
// The sum is worked out on the graphics card, for each pixel the light falls on, as that pixel is drawn: the light
// carries it as its colour node (three's spot light multiplies its light by `colorNode`, called with the place in
// the light's own picture, where it would otherwise read `map`). There is no picture: nothing is worked out for
// each pixel by the page, and nothing is uploaded. All the page does for a frame is move the light and hand over
// six numbers, how far along each wave is.
import * as THREE from 'three/webgpu';
import { abs, float, Fn, min, renderGroup, sin, uniform } from 'three/tsl';
import type { N } from './layers';

export interface CausticsOptions {
  /** No longer used: it was the side of the picture the pattern was drawn in, and there is no picture now. */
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
const TURN = 2 * Math.PI;

export function createCaustics(options: CausticsOptions = {}): Caustics {
  const across = options.across ?? 40, wave = options.wave ?? 1.6, sharp = options.sharp ?? 0.6;
  // (the light stands three times as high as its pool is wide, so its rays are near enough upright)
  const high = 3 * across, light = new THREE.SpotLight(options.colour ?? 0xdffcf4, options.strength ?? 3, 0, Math.atan(0.5 * across / high), 0.35, 0);
  light.castShadow = true; light.shadow.mapSize.setScalar(1024); light.shadow.bias = -0.0005; light.shadow.normalBias = 0.03;
  const kx = WAVES.map(([turn, len]) => (Math.cos(turn) * TURN) / (len * wave)), kz = WAVES.map(([turn, len]) => (Math.sin(turn) * TURN) / (len * wave));
  // (how far a ray is thrown sideways for each unit of slope: set so that the lines are there but not everywhere)
  const c = (0.3 + 0.5 * sharp) * wave * wave * 0.024, amp = WAVES.map(([, len, tall]) => tall * len * len);
  // How far along each wave is at the light's middle, as an angle within one turn. The page works these out, and
  // not the card from the time, because the card's numbers are too coarse for a time that has run for hours: kept
  // within a turn they stay fine for ever.
  // (They are in the group of uniforms that is handed over once for each drawing of the scene, as the light's own
  // numbers are. Left in the group handed over for each object, as a uniform is unless told, the water moved on the
  // rock and stood still on the bed beside it: found by trying, with three 0.187.)
  const first = new THREE.Vector3(), second = new THREE.Vector3(), firstNode: N = uniform(first).setGroup(renderGroup), secondNode: N = uniform(second).setGroup(renderGroup);
  const phase = (w: number): N => { const three: N = w < 3 ? firstNode : secondNode; return w % 3 === 0 ? three.x : w % 3 === 1 ? three.y : three.z; };
  // (the light's picture, 0 to 1 each way: its first column is the light's left, which is the ground's +x; its rows
  // run with the ground's -z)
  (light as any).colorNode = Fn(([coord]: [N]) => {
    const u: N = coord.x.sub(0.5).mul(across), v: N = coord.y.sub(0.5).mul(across);
    let hxx: N = float(0), hzz: N = float(0), hxz: N = float(0);
    WAVES.forEach((_, w) => {
      const s: N = sin(phase(w).add(v.mul(kz[w])).sub(u.mul(kx[w]))).mul(amp[w]);
      hxx = hxx.sub(s.mul(kx[w] * kx[w])); hzz = hzz.sub(s.mul(kz[w] * kz[w])); hxz = hxz.sub(s.mul(kx[w] * kz[w]));
    });
    const det: N = hxx.mul(c).add(1).mul(hzz.mul(c).add(1)).sub(hxz.mul(hxz).mul(c * c));
    return min(1, float(0.3).div(abs(det).add(0.22)).add(0.1));
  });
  const update = (t: number, x = 0, y = 0, z = 0, scale = 1) => {
    // (a little off upright, so the light has a way up that does not change as it is moved)
    const up = high * scale, shade = light.shadow.camera;
    light.position.set(x, y + up, z + 0.02 * up); light.target.position.set(x, y, z);
    // (its shadows are measured only between the light's half height and a little under the ground, so that they
    // are fine enough from so far up)
    if (shade.near !== 0.5 * up) { shade.near = 0.5 * up; shade.far = 1.5 * up; shade.updateProjectionMatrix(); }
    for (let w = 0; w < WAVES.length; w++) { const a = (kx[w] * x + kz[w] * z) / scale + WAVES[w][3] * t; (w < 3 ? first : second).setComponent(w % 3, a - TURN * Math.floor(a / TURN)); }
  };
  update(0);
  return { light, update, dispose() { light.dispose(); } };
}
