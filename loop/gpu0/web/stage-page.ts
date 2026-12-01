// M0 trial P3, kept for M1: one rock on the adapter's stage (now WebGPU), at the views the M0 trial drew on WebGL,
// so each can be laid beside its WebGL picture from loop/gpu0/shots.
import { build } from '@crag/core';
import { createRock, createStage } from '@crag/three';
// @ts-ignore (the WebGL adapter as it was, for the picture beside)
import { createRock as createRockGL, createStage as createStageGL } from '@crag/three-gl';
declare const __ROOT__: string;
const q = new URLSearchParams(location.search), mode = q.get('mode') ?? 'gpu';
const w = window as any;
try {
  const recipe = await (await fetch(`/@fs${__ROOT__}/rocks/${q.get('rock') ?? 'boulder/amphibolite'}/recipe.json`)).json();
  const t0 = performance.now(), rock = build(recipe), built = performance.now() - t0;
  const opts = { still: true, lighting: (q.get('light') ?? 'studio') as any };
  const box = document.getElementById('stage')!;
  const stage: any = mode === 'gl' ? createStageGL(box, opts) : await createStage(box, opts);
  if (!stage) throw new Error('no stage (null)');
  const object: any = mode === 'gl' ? createRockGL(rock) : createRock(rock);
  if (q.get('level')) object.setLevel(Number(q.get('level')));
  stage.setSpecimen(object);
  if (q.get('cut')) stage.setGroundCut(true);
  stage.setView({ turn: Number(q.get('turn') ?? 0.6), tilt: Number(q.get('tilt') ?? 0.16) });
  // (twice: the first frame of a new renderer may still be compiling its pipelines)
  stage.render(); await new Promise((r) => setTimeout(r, 300)); stage.render();
  w.trial = { built, stats: stage.stats(), shot: () => { stage.render(); return stage.canvas.toDataURL('image/png'); },
    frame: () => { const t = performance.now(); for (let i = 0; i < 20; i++) { stage.setView({ turn: 0.6 + i * 0.01 }); stage.render(); } stage.setView({ turn: Number(q.get('turn') ?? 0.6) }); stage.render(); return (performance.now() - t) / 20; } };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
