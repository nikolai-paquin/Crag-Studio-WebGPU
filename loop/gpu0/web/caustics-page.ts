// For laying the caustics worked out on the graphics card beside the caustics as they were, a picture rewritten by
// the page every frame (loop/gpu2/caustics.mjs, which serves this page twice: once with the adapter as it is, once
// with `caustics.ts` swapped for the copy kept in loop/gpu2/caustics-before.ts). One rock on a still stage under
// water. The stage's own light shows time 0 only (a still stage's clock does not run), so for other times the page
// stands a light of its own, made and sized as the stage makes its own, in the stage's place: `trial.at(t)`.
// `trial.update(n)` is the page's own time for each `update()`; `trial.frame(n)` the time of a whole moving frame,
// the card's work waited for.
import { build } from '@crag/core';
import { createCaustics, createRock, createStage } from '@crag/three';
declare const __ROOT__: string;
const q = new URLSearchParams(location.search), w = window as any, num = (k: string, d: number) => Number(q.get(k) ?? d);
let device: any = null;
const asked = (GPUAdapter as any).prototype.requestDevice;
(GPUAdapter as any).prototype.requestDevice = async function (...a: any[]) { device = await asked.apply(this, a); return device; };
try {
  const recipe = await (await fetch(`/@fs${__ROOT__}/rocks/${q.get('rock') ?? 'boulder/amphibolite'}/recipe.json`)).json();
  const rock = build(recipe, q.get('piece') ? { piece: q.get('piece')! } : {});
  const stage = await createStage(document.getElementById('stage')!, { still: true, lighting: 'underwater' });
  if (!stage) throw new Error('no stage (null)');
  const object = createRock(rock);
  object.setLevel(0);
  stage.setSpecimen(object);
  stage.setView({ turn: num('turn', 0.6), tilt: num('tilt', 0.16), zoom: num('zoom', 1) });
  const done = async () => { await device?.queue?.onSubmittedWorkDone?.(); };
  const settle = async () => { stage.render(); await done(); await new Promise((r) => setTimeout(r, 300)); stage.render(); await done(); };
  await settle();
  // (the stage's own caustics light, and one of the page's made the same way: the stage's stands 120 times its
  // scale above the ground, which is how the scale is found)
  let theirs: any = null;
  stage.scene.traverse((o: any) => { if (o.isSpotLight) theirs = o; });
  if (!theirs) throw new Error('the stage has no spot light under water');
  const k = theirs.position.y / 120, mine = createCaustics({ size: 512, wave: 1.8 });
  mine.light.angle = Math.atan(1 / 6); mine.light.visible = false;
  stage.scene.add(mine.light, mine.light.target);
  const move = (t: number) => mine.update(t / Math.sqrt(k), 0, 0, 0, k);
  w.trial = {
    // (the stage's own light, as any caller of the stage sees it)
    own: async () => { theirs.visible = true; mine.light.visible = false; await settle(); },
    at: async (t: number) => { theirs.visible = false; mine.light.visible = true; move(t); await settle(); },
    // (as many updates as fill a fifth of a second, since one alone may be too short for the page's clock)
    update: () => { const t = performance.now(); let n = 0; while (performance.now() - t < 200) { for (let i = 0; i < 20; i++) move((n + i) / 60); n += 20; } return (performance.now() - t) / n; },
    frame: async (n = 30) => {
      theirs.visible = false; mine.light.visible = true; move(0); await settle();
      await done(); const t = performance.now();
      for (let i = 0; i < n; i++) { move(i / 60); stage.render(); }
      await done(); return (performance.now() - t) / n;
    },
    hasMap: () => !!theirs.map, hasNode: () => !!theirs.colorNode,
  };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
