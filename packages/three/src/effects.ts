// Screen-space lighting for the stage, each of the three asked for by name and all off unless asked for:
//   bounce       light thrown back by lit rock (and by a real floor, such as the sea bed) on to rock near it, so a
//                cleft facing a sunlit face is no longer lit by the sky alone;
//   smooth       anti-aliasing over time: each frame is drawn a fraction of a pixel aside and laid over those before;
//   reflections  wet rock mirrors the rock beside it. Only glossy rock does: nothing is added where roughness is
//                0.5 or more, which is every dry rock (a rock's setWet lowers roughness to 0.3 of what it was).
// All three are three.js's own nodes (SSGINode, TRAANode, SSRNode and, for bounce without smooth, DenoiseNode, in
// three/examples/jsm/tsl/display), joined here into one of three's render pipelines; none of their code is copied.
// The scene is drawn once into a picture with a few more beside it (normals, the surface's own colour, roughness,
// how far each pixel moved), the effects are worked out from those, and the result is tone-mapped and put on the
// canvas with its transparency kept.
// With nothing asked for there is no pipeline at all: the stage draws straight to the canvas as it always did.
import * as THREE from 'three/webgpu';
import { Fn, diffuseColor, float, mrt, normalViewGeometry, output, pass, roughness, varying, vec2, vec3, vec4, velocity } from 'three/tsl';
import { ssgi } from 'three/examples/jsm/tsl/display/SSGINode.js';
import { traa } from 'three/examples/jsm/tsl/display/TRAANode.js';
import { ssr } from 'three/examples/jsm/tsl/display/SSRNode.js';
import { denoise } from 'three/examples/jsm/tsl/display/DenoiseNode.js';
import type { N } from './layers';

/** Which screen-space effects are on. All are off unless set. */
export interface Effects { bounce?: boolean; smooth?: boolean; reflections?: boolean }

/** The names of the effects, in the order the pipeline applies them. */
export const EFFECTS = ['bounce', 'reflections', 'smooth'] as const;

/** Frames a view that is held still is drawn for when `smooth` is on, before the picture is taken as settled.
 * Each frame is a twentieth of the picture (three's resolve keeps 0.95 of what came before), and the fractions of
 * a pixel the frames are drawn aside by repeat after 32, so by then every one has been seen. Measured on the trial
 * page (loop/gpu2/effects.mjs, three rocks at 900 by 640, against the picture after 128 frames): after 8 frames a
 * pixel is off by 0.13 to 0.55 of 255 on average, after 32 by 0.03 to 0.14 (28 at the worst pixel), after 64 by
 * 0.02 to 0.04 (15 at the worst). 32 is where another doubling stops buying much. */
export const SETTLE = 32;

/** True when any effect is asked for. */
export const anyEffect = (e: Effects | undefined | null): boolean => !!e && (!!e.bounce || !!e.smooth || !!e.reflections);

/** The effects as three plain yes-or-noes (anything not set is off). */
export const effectsOf = (e: Effects | undefined | null): Required<Effects> => ({ bounce: !!e?.bounce, smooth: !!e?.smooth, reflections: !!e?.reflections });

export interface EffectPipeline {
  /** The effects this pipeline was made with. */
  readonly effects: Required<Effects>;
  /** Frames a held view takes to settle: SETTLE with `smooth`, otherwise 1. */
  readonly settle: number;
  /** Tells the effects how big the thing looked at is (metres), which sets how far a reflection reaches and how
   * thick the rock is taken to be behind what the eye sees. */
  setScale(metres: number): void;
  /** Draws one frame. With `held`, the view is taken as standing still and new: what was gathered over earlier
   * frames is thrown away and `settle` frames are drawn at once, so the canvas holds the settled picture. */
  render(held?: boolean): void;
  dispose(): void;
}

/** Makes the pipeline for a scene and camera drawn by `renderer`. Give it at least one effect: with none on it
 * would only draw the scene the long way round (the stage does not make one then). */
export function createEffects(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, effects: Effects): EffectPipeline {
  const on = effectsOf(effects);
  // The scene, drawn off screen. Without `smooth` it keeps the renderer's own anti-aliasing (several samples a
  // pixel); with it, one sample a pixel, since the frames laid over each other do that work and three's resolve
  // expects single samples.
  const scenePass: N = pass(scene, camera, on.smooth ? { samples: 0 } : {});
  // (the stage's pool of light and its shadow-catching floor are drawn through these pictures too, over the buried
  // part of a rock; they are not lit surfaces, so they are written as having no colour to bounce and as fully rough.
  // The normals are the mesh's own, not those bent by the normal map: a ray thrown from a bent normal dips under
  // the flat surface it left and takes that for a hit, which showed as a grey veil over wet rock on the trial page)
  // (the stage's floor for bounce, BOUNCE_FLOOR, is a lit surface that is seen by the effects and not by the eye:
  // it throws light and is not itself given any, so it too is written as having no colour to bounce)
  const lit = (yes: N, no: N): N => Fn((builder: N) => (builder.material?.isMeshStandardMaterial && !builder.material.userData?.[BOUNCE_FLOOR] ? yes : no))();
  const targets: Record<string, N> = { output };
  // (a graphics card takes 32 bytes a pixel across such pictures unless asked for more, which is four of them at
  // eight bytes each, the picture itself being one. So what the effects need is packed into the other three, each
  // thing where the effect that reads it looks: the normal with the roughness in its fourth place; the lit scene
  // with the blue of the surface's own colour in its fourth place; how far the pixel moved, in the first two
  // places, with the red and green of the surface's colour in the other two)
  const own: N = lit(diffuseColor.rgb, vec3(0));
  if (on.bounce || on.reflections) targets.normal = vec4(normalViewGeometry, lit(roughness, float(1)));
  // (the lit scene as the bounce is to see it: the same as the picture itself, except that it also holds the floor
  // for bounce, which leaves the picture itself untouched. These extra pictures are written without blending, so
  // whatever is drawn last at a pixel is what they hold: the floor, drawn after the pool of light and the shadow)
  if (on.bounce) targets.seen = vec4(output.rgb, own.b);
  // (how far each pixel moved is worked out at the vertices and carried across the triangle as one value. Left to
  // itself three carries two positions and works it out per pixel, and with the rock's own, and the ground cut's
  // clipping plane, that is one more than the 16 values a vertex may hand on: the rock was then not drawn at all)
  if (on.smooth || on.bounce) targets.velocity = vec4((on.smooth ? varying(velocity) : vec2(0)) as N, (on.bounce ? own.rg : vec2(0)) as N);
  scenePass.setMRT(mrt(targets));
  const colour: N = scenePass.getTextureNode('output'), depth: N = scenePass.getTextureNode('depth');
  const normal: N = targets.normal ? scenePass.getTextureNode('normal') : null;

  let out: N = colour, gi: N = null, mirror: N = null, resolve: N = null, clean: N = null;
  if (on.bounce) {
    gi = ssgi(scenePass.getTextureNode('seen'), depth, normal, camera);
    let light: N = gi.getGINode();
    if (!on.smooth) {
      // (three's bounce is grainy by design and leans on the frames laid over each other to even it out; without
      // them it is told not to vary from frame to frame, given more samples, and smoothed across the picture)
      gi.useTemporalFiltering = false; gi.sliceCount.value = 2; gi.stepCount.value = 8;
      clean = denoise(light, depth, normal, camera);
      light = clean;
    }
    // (only the light is used, not the darkening of corners three works out with it: the baked maps already hold
    // each rock's own occlusion, and ambient occlusion by itself was tried on this stage before and taken out)
    out = vec4(out.rgb.add(vec3(scenePass.getTextureNode('velocity').ba, scenePass.getTextureNode('seen').a).mul(light.rgb).mul(BOUNCE)), out.a);
  }
  if (on.reflections) {
    const rough: N = scenePass.getTextureNode('normal').a;
    // (how much of a mirror a surface is: none at roughness 0.5 and above, rising as it gets glossier. three's
    // node calls this input metalness; it is used as the strength of the reflection and nothing else)
    const shine: N = float(0.5).sub(rough).div(0.3).clamp(0, 1).mul(SHINE);
    mirror = ssr(colour, depth, normal, { metalnessNode: shine, roughnessNode: rough, reflectNonMetals: true, camera });
    out = vec4(out.rgb.add(vec3(mirror.rgb)), out.a);
  }
  if (on.smooth) {
    resolve = traa(out, depth, scenePass.getTextureNode('velocity'), camera);
    // (three draws its resolve as an opaque thing, which would fill the canvas in: the stage's is see-through round
    // the rock. Told not to blend, it writes the transparency it worked out as it is. This is the node's own
    // material, which three does not promise to keep by that name; without it the picture is still drawn, opaque)
    const paint = resolve._resolveMaterial as THREE.Material | undefined;
    if (paint) paint.blending = THREE.NoBlending;
    out = resolve;
  }

  const pipeline = new THREE.RenderPipeline(renderer, out);
  const setScale = (metres: number) => {
    const s = Math.max(0.01, metres);
    if (gi) gi.thickness.value = 0.1 * s;
    if (mirror) { mirror.maxDistance.value = 0.6 * s; mirror.thickness.value = 0.02 * s; }
    if (clean) { clean.depthPhi.value = 0.5 * s; }
  };
  setScale(1);
  // three works its effects out once for each of its own frames, which it counts from the browser's animation
  // frames: a second frame drawn within one of those would show the first again. The stage draws when it is asked
  // to, and a held view draws many frames at once, so the count is moved on by hand before every frame. This
  // reaches into the renderer (`_nodes`), which three does not promise to keep: where it is missing, a held view
  // is drawn once and settles over the frames that follow instead.
  const nodeFrame = (renderer as unknown as { _nodes?: { nodeFrame?: { update(): void } } })._nodes?.nodeFrame;
  const one = () => { nodeFrame?.update(); renderer.info.reset(); pipeline.render(); };
  return {
    effects: on,
    settle: on.smooth ? SETTLE : 1,
    setScale,
    render(held = false) {
      if (!held || !resolve || !nodeFrame) { one(); return; }
      // (a size of one pixel makes three's resolve start its history again from the next frame it is given)
      resolve.setSize(1, 1);
      for (let i = 0; i < SETTLE; i++) one();
    },
    dispose() { pipeline.dispose(); gi?.dispose(); mirror?.dispose(); resolve?.dispose(); clean?.dispose(); scenePass.dispose(); },
  };
}

/** The key under which a material's `userData` says it is the stage's floor for bounce: a lit surface drawn into
 * the pictures the effects read (with its depth) while leaving the picture on the canvas as it was. */
export const BOUNCE_FLOOR = 'cragBounceFloor';

// How strongly the bounced light is added (three's node already multiplies it by its own `giIntensity`), and the
// most a wet surface mirrors, looking along it. Both set by looking at the trial pictures (loop/gpu2/effects.mjs).
const BOUNCE = 1;
const SHINE = 0.6;
