// For looking at the stage's screen-space effects (loop/gpu2/effects.mjs): one rock on a still stage, as the query
// says (`rock`, `piece`, `light`, `wet` 0 to 1, `cut` for the ground cut, `zoom`, `turn`, `tilt`). The script turns
// effects on and off with `trial.set('bounce,smooth')` and times frames with `trial.frame()`. The page behind the
// canvas is slate blue, not black, so a canvas that has lost its transparency shows.
import { build } from '@crag/core';
import { createRock, createStage, SETTLE } from '@crag/three';
declare const __ROOT__: string;
const q = new URLSearchParams(location.search), w = window as any, num = (k: string, d: number) => Number(q.get(k) ?? d);
// (the graphics device, for waiting until the card has truly finished its frames: the stage keeps its renderer to
// itself, so the device is caught as the browser hands it over)
let device: any = null;
const asked = (GPUAdapter as any).prototype.requestDevice;
(GPUAdapter as any).prototype.requestDevice = async function (...a: any[]) { device = await asked.apply(this, a); return device; };
try {
  const recipe = await (await fetch(`/@fs${__ROOT__}/rocks/${q.get('rock') ?? 'boulder/amphibolite'}/recipe.json`)).json();
  const rock = build(recipe, q.get('piece') ? { piece: q.get('piece')! } : {});
  const stage = await createStage(document.getElementById('stage')!, { still: true, lighting: (q.get('light') ?? 'studio') as any });
  if (!stage) throw new Error('no stage (null)');
  const object = createRock(rock);
  object.setLevel(0);
  if (num('wet', 0) > 0) object.setWet(num('wet', 0));
  stage.setSpecimen(object);
  if (q.get('cut')) stage.setGroundCut(true);
  const view = { turn: num('turn', 0.6), tilt: num('tilt', 0.16), zoom: num('zoom', 1) };
  stage.setView(view);
  const done = async () => { await device?.queue?.onSubmittedWorkDone?.(); };
  const settle = async () => { stage.render(); await done(); await new Promise((r) => setTimeout(r, 300)); stage.render(); await done(); };
  await settle();
  w.trial = {
    // (turns on the effects named, comma separated; '' for none. Drawn twice: the first frames may still be compiling)
    set: async (names: string) => { const on = names.split(',').filter(Boolean); stage.setEffects({ bounce: on.includes('bounce'), smooth: on.includes('smooth'), reflections: on.includes('reflections') }); await settle(); return stage.effects(); },
    stats: () => stage.stats(),
    // (milliseconds for each frame drawn, the card's work included: `n` renders of a turning view, each of which
    // is SETTLE frames when `smooth` is on, then a wait for the card)
    frame: async (n = 12) => {
      const each = stage.effects().smooth ? SETTLE : 1;
      await done(); const t = performance.now();
      for (let i = 0; i < n; i++) { stage.setView({ turn: view.turn + (i + 1) * 0.002 }); stage.render(); }
      await done(); const ms = (performance.now() - t) / (n * each);
      stage.setView(view); await settle(); return ms;
    },
    hasDevice: () => !!device,
  };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
