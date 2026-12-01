// For looking at close-up detail (loop/gpu2/close.mjs): one rock on the stage, with relief and grain as the query
// says (`relief` and `grain`, 0 to 1), as close as `zoom` says.
import { build } from '@crag/core';
import { createRock, createStage } from '@crag/three';
declare const __ROOT__: string;
const q = new URLSearchParams(location.search), w = window as any, num = (k: string, d: number) => Number(q.get(k) ?? d);
try {
  const recipe = await (await fetch(`/@fs${__ROOT__}/rocks/${q.get('rock') ?? 'boulder/amphibolite'}/recipe.json`)).json();
  const rock = build(recipe, q.get('piece') ? { piece: q.get('piece')! } : {});
  const stage: any = await createStage(document.getElementById('stage')!, { still: true, lighting: (q.get('light') ?? 'studio') as any });
  if (!stage) throw new Error('no stage (null)');
  const relief = num('relief', 1), grain = num('grain', 1);
  const object: any = createRock(rock, { detail: relief <= 0 && grain <= 0 ? false : { relief, grain } });
  object.setLevel(num('level', 0));
  stage.setSpecimen(object);
  stage.setView({ turn: num('turn', 0.6), tilt: num('tilt', 0.16), zoom: num('zoom', 1) });
  stage.render(); await new Promise((r) => setTimeout(r, 400)); stage.render();
  w.trial = { shot: () => { stage.render(); return true; },
    frame: async () => { const t = performance.now(); for (let i = 0; i < 30; i++) { stage.setView({ turn: num('turn', 0.6) + i * 0.002 }); stage.render(); } await stage.renderer?.backend?.device?.queue?.onSubmittedWorkDone?.(); const ms = (performance.now() - t) / 30; stage.setView({ turn: num('turn', 0.6) }); stage.render(); return ms; } };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
