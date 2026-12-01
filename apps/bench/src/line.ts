// The line bench: a hundred basalt wall pieces stood along a straight line, loaded from files the `crag` command
// wrote beforehand. Nothing is built here: this page does not import the generator at all. It draws the line two
// ways and prints what each costs:
//   objects    standRock(): one object with its levels of detail for every copy (how rock was stood before)
//   instanced  standMany(): one draw call for each level of detail, each copy's level chosen every frame, a
//              dithered cross-fade where levels hand over, copies out of sight kept in the shadow map when near
//
// The files (git-ignored) come from:  npm run build && npm run crag -- export rocks/cliff/basalt-kit/recipe.json -o out/basalt-kit
//
// Address (line.html): ?mode=objects|instanced which to show (default instanced), &copies= how many (default 100),
// &card to have the graphics card choose each copy's level (standMany's `compute`) and not the page,
// &walk=0 to stand still, &shot to hold still, measure both ways and set window.__ready. Keys: 1 objects,
// 2 instanced, space to stop or start walking, b to measure again, c a column field behind the line (the cheap far
// form, in the built rock's average colour), h the first pieces' collision hulls. Scripts drive it through window.cragLine.
import * as THREE from 'three/webgpu';
import { createColumnField, createRenderer, finished, loadRock, standMany, standRock, type ColumnField, type LoadedRock, type Many, type Place } from '@crag/three';
import wallA from '../../../out/basalt-kit/basalt-kit-wall-a.glb?url';
import wallB from '../../../out/basalt-kit/basalt-kit-wall-b.glb?url';

const params = new URLSearchParams(location.search), shot = params.has('shot');
const note = document.getElementById('note')!, holder = document.getElementById('stage')!;
const copies = Math.max(2, Math.min(2000, Number(params.get('copies')) || 100));
type Mode = 'objects' | 'instanced';
let mode: Mode = params.get('mode') === 'objects' ? 'objects' : 'instanced';

async function main() {
  const canvas = document.createElement('canvas');
  const renderer = await createRenderer({ canvas });
  if (!renderer) { note.textContent = 'This browser has no WebGPU, which this page draws with.'; return; }
  holder.append(canvas);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9cfe0');
  scene.fog = new THREE.Fog('#b9cfe0', 300, 1100);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.2, 1400);
  scene.add(new THREE.HemisphereLight('#dbe8f5', '#6b5d4c', 1.1));
  const sun = new THREE.DirectionalLight('#fff2dc', 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: '#6f6a5c', roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);

  // The pre-built rock: fetched from this page's own origin and read by the adapter. No build.
  const started = performance.now();
  const bytes = await Promise.all([wallA, wallB].map(async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); }));
  const fetched = performance.now();
  const rocks: LoadedRock[] = await Promise.all(bytes.map((b) => loadRock(b)));
  const loadMs = performance.now() - started, megabytes = bytes.reduce((s, b) => s + b.byteLength, 0) / 1048576;

  // The line: copies nine tenths of a width apart along x, the two walls taking turns, all facing +z.
  // (the kit's walls are 10 m wide as asked for and built a little over; a row steps nine tenths of that)
  const step = 0.9 * 10, length = (copies - 1) * step;
  const places: Place[][] = [[], []];
  for (let i = 0; i < copies; i++) places[i % 2].push({ x: i * step - length / 2, y: 0, z: 0, turn: 0, scale: [1, 1, 1] });
  const triangles = rocks[0].pieces[0].levels.map((l) => l.triangles);

  let objects: THREE.Group[] = [], many: Many[] = [];
  const show = (next: Mode) => {
    for (const g of objects) scene.remove(g);
    for (const m of many) { scene.remove(m.group); m.dispose(); }
    objects = []; many = [];
    mode = next;
    if (mode === 'objects') { objects = rocks.map((r, i) => standRock(r, places[i])); scene.add(...objects); }
    else { many = rocks.map((r, i) => standMany(r, places[i], params.has('card') ? { compute: renderer } : {})); scene.add(...many.map((m) => m.group)); }
  };

  // The column field: the cheap form of the same rock, standing in a band behind the built pieces for the line's
  // whole length, in the average colour the exporter wrote into the pieces' files. And the collision hulls of the
  // first few pieces, drawn as wire.
  let field: ColumnField | null = null, hulls: THREE.Group | null = null;
  const columns = (on: boolean) => {
    if (field) { field.dispose(); field = null; }
    if (on) { field = createColumnField([[-length / 2 - 5, 0], [length / 2 + 5, 0]], 'right', { front: 2.2, depth: 7, height: 9.5, width: 0.9, colour: rocks[0].pieces[0].colour, seed: 5 }); scene.add(field.mesh); }
  };
  const wires = (on: boolean) => {
    if (hulls) { scene.remove(hulls); hulls.traverse((o) => { const m = o as THREE.LineSegments; m.geometry?.dispose(); }); hulls = null; }
    if (!on) return;
    hulls = new THREE.Group();
    for (let i = 0; i < Math.min(copies, 12); i++) {
      const c = rocks[i % 2].pieces[0].collision, at = places[i % 2][Math.floor(i / 2)];
      if (!c || !at) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(c.hull.positions, 3)); g.setIndex(new THREE.BufferAttribute(c.hull.indices, 1));
      const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: '#ffd24a' }));
      wire.position.set(at.x, at.y, at.z);
      hulls.add(wire); g.dispose();
    }
    scene.add(hulls);
  };

  // The eye: at walking height in front of the line, looking along it, so pieces are seen from 15 m to its far end.
  let along = -length / 2 + 40, walking = !shot && params.get('walk') !== '0' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const place = () => {
    camera.position.set(along, 1.7, 26);
    camera.lookAt(along + 90, 6, 0);
    sun.target.position.set(along + 30, 0, 0);
    sun.position.set(along + 30 - 60, 110, 90);
  };
  const resize = () => { const w = holder.clientWidth || 1, h = holder.clientHeight || 1; renderer.setSize(w, h, false); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; camera.aspect = w / h; camera.updateProjectionMatrix(); };
  renderer.info.autoReset = false;
  const frame = () => { place(); for (const m of many) m.update(camera); renderer.info.reset(); renderer.render(scene, camera); };

  // What a way of drawing costs here: frames drawn back to back, waiting for the graphics card each time (the
  // page waits for it to say it has finished), so the time is true even in a hidden tab, where the frame counter is not.
  const measure = async (which: Mode, frames = 90) => {
    show(which);
    for (let i = 0; i < 12; i++) { frame(); await finished(renderer); }
    const t = performance.now();
    for (let i = 0; i < frames; i++) { frame(); await finished(renderer); }
    const ms = (performance.now() - t) / frames;
    return { mode: which, ms, calls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, objects: which === 'objects' ? copies : many.length * triangles.length, levels: which === 'instanced' ? many.map((m) => m.drawn()).reduce((a, b) => a.map((v, i) => v + b[i])) : null };
  };
  let results: Awaited<ReturnType<typeof measure>>[] = [];
  const report = () => {
    const row = (r: (typeof results)[number]) => `<tr><td>${r.mode === 'objects' ? 'One object a copy (standRock)' : 'Instanced (standMany)'}</td><td><b>${r.calls}</b></td><td>${r.triangles.toLocaleString()}</td><td><b>${r.ms.toFixed(2)} ms</b></td><td>${r.levels ? r.levels.join(' / ') : ''}</td></tr>`;
    note.innerHTML = `<b>${copies}</b> basalt wall pieces along ${Math.round(length)} m, from pre-built files: ${megabytes.toFixed(1)} MB read and made ready in <b>${Math.round(loadMs)} ms</b> (${Math.round(fetched - started)} ms of it fetching); nothing built. Each piece is ${triangles.join(' / ')} triangles at its four levels.`
      + `<table><tr><th>Drawn as</th><th>Draw calls</th><th>Triangles</th><th>Frame</th><th>Copies at each level</th></tr>${results.map(row).join('')}</table>`
      + `Showing <b>${mode}</b>. <kbd>1</kbd> objects, <kbd>2</kbd> instanced, <kbd>space</kbd> ${walking ? 'stop' : 'walk'}, <kbd>b</kbd> measure again, <kbd>c</kbd> column field${field ? ` (${field.columns.toLocaleString()} columns, ${field.triangles.toLocaleString()} triangles, one draw call)` : ''}, <kbd>h</kbd> collision hulls. Draw calls and triangles count the shadow pass too.`;
  };
  // (a measurement waits on the graphics card between frames: the page's own frames hold off until it is done)
  let measuring: Promise<unknown> | null = null;
  const bench = () => (measuring = (async () => { const keep = mode; results = [await measure('objects'), await measure('instanced')]; measuring = null; show(keep); report(); return results; })());

  resize();
  addEventListener('resize', resize);
  show(mode);
  bench();
  addEventListener('keydown', (e) => {
    if (e.key === '1') { show('objects'); report(); } else if (e.key === '2') { show('instanced'); report(); }
    else if (e.key === 'c') { columns(!field); report(); } else if (e.key === 'h') wires(!hulls);
    else if (e.key === ' ') { walking = !walking; report(); e.preventDefault(); } else if (e.key === 'b') bench();
  });
  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    // (walking along the line at a brisk pace, and back to the start at its end)
    if (walking) { along += 9 * dt; if (along > length / 2 - 120) along = -length / 2 + 40; }
    if (!document.hidden && !measuring) frame();
    requestAnimationFrame(tick);
  };
  frame();
  (window as unknown as Record<string, unknown>).cragLine = { bench, results: () => results, show: (m: Mode) => { show(m); report(); }, screenshot: () => { frame(); return canvas.toDataURL('image/png'); }, at: (x: number) => { along = x; frame(); }, loadMs: () => loadMs,
    columns: (on: boolean) => { columns(on); frame(); return field ? { columns: field.columns, triangles: field.triangles } : null; }, hulls: (on: boolean) => { wires(on); frame(); } };
  if (params.has('columns')) columns(true);
  if (params.has('hulls')) wires(true);
  await measuring;
  (window as unknown as { __ready: boolean }).__ready = true;
  if (!shot) requestAnimationFrame(tick);
}
main().catch((e) => { note.textContent = String(e); (window as unknown as { __failed: string }).__failed = String(e); });
