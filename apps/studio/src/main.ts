// The studio: the list of rocks on the left, the stage in the middle with the rock's figures under it, the inspector
// built from the recipe's schema on the right. Keyboard first: Cmd-K for everything, undo and redo, share links.
// A change is shown at once as a quick preview (one mesh, coloured at its vertices) and, when the sliders rest, as
// the full build (four levels with their baked maps), both made in workers.
//
// Address: ?rock=<id> picks a rock; &seed= &light= &level= &show= &zoom= &turn= &tilt= set the view; &shot holds
// everything still for a screenshot and sets window.__ready when the full build is drawn; #r=<payload> carries an
// edited recipe. Scripts drive it through window.cragStudio (see api below). The stage's screen-space effects (bounce
// light, anti-aliasing over time, reflections on wet rock) are on when the studio is used by hand and off for &shot,
// so the pictures scripts take stay as they were; &effects=off and &effects=on say otherwise.
// The page's shape follows Foliage's studio, and the script API Terrain's (same author, MIT).
import { COVERS, defaults, dress, kitOf, KINDS, normalise, schema, validate, type Kind, type Recipe, type Rock } from '@crag/core';
import { createKit, createRock, createStage, LIGHTINGS, SHOWS, type Lighting, type RockObject, type Show } from '@crag/three';
import { createInspector, type Where } from './inspector';
import { createPalette, type Command } from './palette';
import { codeSnippet, minimalJson, minimalRecipe, recipeFromHash, shareUrl } from './share';
import { createShortcuts } from './shortcuts';
import { createLevels, type Form, type Levels } from './levels';
import { History } from './state';
import { copy, toast, topBar } from './ui';
import type { BuildReply, BuildRequest } from './worker';

const $ = (id: string) => document.getElementById(id)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  Object.assign(n, props);
  n.append(...kids);
  return n;
};

// The recipes: every rocks/<kind>/<id>/recipe.json, found at build time.
const files = import.meta.glob('../../../rocks/**/recipe.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const entries: Recipe[] = [];
for (const [path, json] of Object.entries(files)) {
  const problems = validate(json);
  if (problems.length) console.warn(`${path}: ${problems.join(' ')}`); else entries.push(normalise(json));
}
entries.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name));
const fileOf = (id: string) => entries.find((r) => r.id === id);

const params = new URLSearchParams(location.search);
const shot = params.has('shot');
const LEVELS = ['auto', '0', '1', '2', '3'] as const;
/** What the Detail menu offers: the share of each level's triangle budget a full build spends. */
const DETAILS = ['100%', '75%', '50%', '35%', '25%', '15%'] as const;
const detailNow = () => Number(view.detail.replace('%', '')) / 100;
/** What the Piece menu offers: the first piece, the whole kit in a row, or any piece a kit can have. */
const PIECES = ['first', 'row', 'wall-a', 'wall-b', 'wall-c', 'wall-d', 'cap', 'nose', 'corner', 'mouth', 'tunnel', 'chamber', 'pillar', 'squeeze', 'rise', 'end', 'bend-left', 'bend-right', 'fork', 'stalagmite', 'stalactite', 'column', 'cluster', 'fringe'] as const;
const view = {
  light: (LIGHTINGS as readonly string[]).includes(params.get('light') ?? '') ? (params.get('light') as Lighting) : 'studio' as Lighting,
  level: (LEVELS as readonly string[]).includes(params.get('level') ?? '') ? params.get('level')! : shot ? '0' : 'auto',
  show: (SHOWS as readonly string[]).includes(params.get('show') ?? '') ? (params.get('show') as Show) : 'lit' as Show,
  wire: params.has('wire'),
  // (how wet the rock looks, 0 to 1: a run-time switch on the lit material, not part of the build)
  wet: Math.min(1, Math.max(0, Number(params.get('wet')) || 0)),
  // (what is under the ground line is hidden unless asked for: it is buried when the piece is stood on land)
  whole: params.has('whole'),
  // (a cliff recipe that gives a kit: every piece in a row, or one piece by name; the first piece if neither)
  kit: params.has('kit'),
  piece: params.get('piece') ?? '',
  // (how much of each level's triangle budget full builds and exports spend: lighter rock for a game that needs it)
  detail: (DETAILS as readonly string[]).includes(`${params.get('detail')}%`) ? `${params.get('detail')}%` : '100%',
};
const shared = recipeFromHash(location.hash);
let work: Recipe = shared ?? structuredClone(fileOf(params.get('rock') ?? '') ?? entries[0] ?? defaults('boulder'));
if (!shared && params.has('seed') && Number.isInteger(Number(params.get('seed')))) work.seed = Number(params.get('seed')) >>> 0;
const past = new History<Recipe>(structuredClone(work));

const effects = params.get('effects') === 'on' || (!shot && params.get('effects') !== 'off');
const stage = await createStage($('stage'), { lighting: view.light, still: shot, zoom: Number(params.get('zoom')) || 1, effects: effects ? { bounce: true, smooth: true, reflections: true } : undefined });
if (stage && (params.has('turn') || params.has('tilt'))) stage.setView({ turn: params.has('turn') ? (Number(params.get('turn')) * Math.PI) / 180 : undefined, tilt: params.has('tilt') ? (Number(params.get('tilt')) * Math.PI) / 180 : undefined });
if (stage && shot && !params.has('turn')) stage.setView({ turn: 0.6 });
stage?.setGroundCut(!view.whole);

// Building. Two workers: one answers previews, one makes full builds and is stopped and started afresh when the
// recipe changes under it, so a full build of an old recipe never holds up the next.
interface Built { recipe: string; rock: Rock; reply: BuildReply }
let forms: Levels | null = null;
let object: RockObject | null = null, full: Built | null = null, fullFor = '', fresh = true, ticket = 0, failure = '';
let previewBusy = false, previewNext: Recipe | null = null, fullTimer = 0;
let waiting: ((b: Built) => void)[] = [], failing: ((e: Error) => void)[] = [];
const spawn = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const previewer = spawn();
let fuller = spawn();
const errorBox = el('p', { className: 'error', hidden: true });
errorBox.setAttribute('role', 'alert');
$('stage').append(errorBox);
const fail = (message: string) => { failure = message; errorBox.textContent = message; errorBox.hidden = !message; };

/** What stands for the recipe and how it is being looked at: a build is good only for the view it was made for. */
const keyNow = () => minimalJson(work) + (view.kit ? '|kit' : view.piece ? `|${view.piece}` : '') + (view.detail === '100%' ? '' : `|${view.detail}`);
const pieceAsked = () => (view.kit ? '*' : view.piece || undefined);
function show(rock: Rock, reply?: BuildReply) {
  if (!stage) return;
  const next = reply?.others?.length ? createKit([rock, ...reply.others], reply.places ?? [], reply.back ?? [], reply.up ?? []) : createRock(rock);
  next.setLevel(rock.pieces[0].levels.length > 1 && view.level !== 'auto' ? Number(view.level) : 'auto');
  if (rock.pieces[0].levels[0].maps) next.setShow(view.show);
  next.setWireframe(view.wire);
  next.setWet(view.wet);
  stage.setSpecimen(next, !fresh);
  fresh = false;
  object?.dispose();
  object = next;
  label();
}
previewer.onmessage = (e: MessageEvent<BuildReply>) => {
  previewBusy = false;
  const key = keyNow();
  if (e.data.error) fail(e.data.error);
  // (a preview is shown only while no full build of this very recipe is)
  else if (e.data.rock && e.data.id === ticket && full?.recipe !== key) { fail(''); show(e.data.rock, e.data); }
  if (previewNext) { const r = previewNext; previewNext = null; preview(r); }
};
function preview(r: Recipe) {
  if (previewBusy) { previewNext = r; return; }
  previewBusy = true;
  previewer.postMessage({ id: ticket, recipe: r, quality: 'preview', piece: pieceAsked() } satisfies BuildRequest);
}
function startFull() {
  const key = keyNow(), id = ticket;
  if (fullFor) { fuller.terminate(); fuller = spawn(); }
  fullFor = key;
  document.body.classList.add('building');
  fuller.onmessage = (e: MessageEvent<BuildReply>) => {
    fullFor = '';
    document.body.classList.remove('building');
    if (e.data.id !== id || id !== ticket) return;
    if (e.data.error || !e.data.rock) { fail(e.data.error ?? 'The build failed.'); for (const f of failing.splice(0)) f(new Error(failure)); waiting = []; return; }
    fail('');
    full = { recipe: key, rock: e.data.rock, reply: e.data };
    show(e.data.rock, e.data);
    // (two frames on, so the picture a script takes next holds this build)
    const done = full;
    requestAnimationFrame(() => requestAnimationFrame(() => { for (const w of waiting.splice(0)) w(done); failing = []; }));
  };
  fuller.postMessage({ id, recipe: work, quality: 'full', piece: pieceAsked(), detail: detailNow() } satisfies BuildRequest);
}
/** Shows the recipe as it now stands: a preview at once (unless `quiet`), the full build when the edits rest. */
function rebuild(immediate = false) {
  ticket++;
  full = full?.recipe === keyNow() ? full : null;
  clearTimeout(fullTimer);
  if (!shot && !immediate) preview(work);
  fullTimer = window.setTimeout(startFull, shot || immediate ? 0 : 350);
  label();
}
const whenBuilt = () => new Promise<Built>((resolve, reject) => {
  if (full && full.recipe === keyNow() && !fullFor) resolve(full); else { waiting.push(resolve); failing.push(reject); }
});

// The label under the stage: the rock's name and its figures.
const fmt = new Intl.NumberFormat('en');
const cells = new Map<string, HTMLElement>();
const title = el('h1'), sub = el('span');
const stats = el('dl', { className: 'stats' });
for (const k of ['Triangles', 'Levels', 'Maps', 'Recipe', 'GLB', 'Build']) {
  const dd = el('dd');
  cells.set(k, dd);
  stats.append(el('div', {}, el('dt', { textContent: k }), dd));
}
$('label').append(el('div', { className: 'title', ariaLive: 'polite' }, title, sub), stats);
function label() {
  forms?.sync();
  const put = (k: string, v: string) => { const c = cells.get(k)!; if (c.textContent !== v) c.textContent = v; };
  title.textContent = work.name;
  sub.textContent = work.kind;
  const f = full?.recipe === keyNow() ? full : null, levels = f?.rock.pieces[0].levels;
  put('Triangles', object ? fmt.format(object.triangles()) : '–');
  put('Levels', levels ? levels.map((l) => fmt.format(l.triangles)).join(' · ') : '–');
  put('Maps', levels?.[0].maps ? `${levels[0].maps.size} px` : '–');
  put('Recipe', `${new TextEncoder().encode(minimalJson(work)).length} B`);
  put('GLB', f?.reply.glb ? `${(f.reply.glb.length / 1024).toFixed(0)} KB` : '–');
  // (a time is never the same twice: left out of a screenshot)
  put('Build', f?.reply.ms && !shot ? `${(f.reply.ms / 1000).toFixed(1)} s` : '–');
}
// The level switch over the stage (levels.ts): Detailed, Game near, Game far, and the rock at its distance.
forms = stage && !shot ? createLevels({
  host: $('stage'), stage,
  detail: () => view.detail, level: () => view.level, gameDetail: () => gameDetail,
  setDetail: (v) => setDetail(v), setLevel: (v) => setLevel(v),
  size: () => { const f = normalise(work).form; return Math.max(f.width, f.height, f.depth ?? 0); },
  triangles: () => object?.triangles() ?? 0,
  maps: () => { const l = full?.rock.pieces[0].levels, i = view.level === 'auto' ? 0 : Number(view.level); return l?.[Math.min(i, l.length - 1)]?.maps?.size ?? 0; },
}) : null;
stage?.onFrame(() => { if (object) { const c = cells.get('Triangles')!, v = fmt.format(object.triangles()); if (c.textContent !== v) c.textContent = v; } });

// The kinds of rock a shape can be given. Each is a recipe the rock is taken from: every boulder that is one stone
// of one kind of rock (not a set, and not one of the boulders that are there for their size or their cover), and a
// few rocks that have no boulder of their own, taken from the landform that shows them.
const NOT_A_TYPE = ['block', 'pebble', 'cobble', 'great-block', 'house-block', 'erratic', 'tide-rock', 'mossy-boulder', 'quartz-vein-boulder', 'basalt-knob'];
const TYPE_FROM: Record<string, string> = { 'quartzite-crag': 'Quartzite', 'shale-bank': 'Shale', 'chalk-cliff': 'Chalk', 'schist-fin': 'Schist', 'gneiss-crag': 'Gneiss', 'scoria-heap': 'Scoria', 'tuff-cones': 'Tuff', 'slickrock-dome': 'Slickrock sandstone', 'dolomite-ledges': 'Dolomite', 'glacier-serac': 'Glacier ice', 'reef-rock': 'Reef rock', 'badlands-ridge': 'Clay', 'pahoehoe-lava': 'Pahoehoe lava', 'travertine-terrace': 'Travertine', 'packed-snow': 'Packed snow' };
const rockTypes = entries.filter((r) => TYPE_FROM[r.id] || (r.kind === 'boulder' && !(r.form?.variants && r.form.variants > 1) && !NOT_A_TYPE.includes(r.id)))
  .map((r) => ({ id: r.id, name: TYPE_FROM[r.id] ?? r.name.replace(/ (boulder|block|slab|piece)$/i, '') })).sort((a, b) => a.name.localeCompare(b.name));
// Which rock a recipe is in: the listed rock whose surface it has, covers apart (they are the shape's own). A recipe
// whose surface has been changed by hand is in none of them.
const rockKey = (r: Recipe) => JSON.stringify(Object.entries(r.surface ?? {}).filter(([k]) => !COVERS.includes(k)).sort(([a], [b]) => a.localeCompare(b)));
const rockKeys = new Map<string, string>();
for (const t of rockTypes) { const k = rockKey(fileOf(t.id)!); if (!rockKeys.has(k)) rockKeys.set(k, t.id); }
const rockOf = (r: Recipe) => rockKeys.get(rockKey(r)) ?? '';
const setRock = (id: string) => { const from = fileOf(id); if (from) change((r) => Object.assign(r, dress(r, from)), 'rock'); };

// Editing, with undo.
const inspector = createInspector($('panel'), {
  edit(where, key, value) { change((r) => { if (where === 'root') (r as unknown as Record<string, unknown>)[key] = value; else (r[where] as unknown as Record<string, unknown>)[key] = value; }, `${where}.${key}`); },
  randomise: () => change((r) => { r.seed = Math.floor(Math.random() * 4294967296); }, 'seed'),
  reset: () => { const f = fileOf(work.id); if (f) change((r) => Object.assign(r, structuredClone(f)), ''); },
  setSeed: (n) => change((r) => { r.seed = n; }, 'seed'),
  rocks: rockTypes, setRock, rockOf,
  view: {
    get light() { return view.light; }, lights: LIGHTINGS, get level() { return view.level; }, levels: LEVELS, get show() { return view.show; }, shows: SHOWS, get wire() { return view.wire; }, get piece() { return view.kit ? 'row' : view.piece || 'first'; }, pieces: PIECES, get whole() { return view.whole; }, get detail() { return view.detail; }, details: DETAILS,
    setLight: (v) => setLight(v as Lighting), setLevel: (v) => setLevel(v), setShow: (v) => setShow(v as Show), setWire: (v) => setWire(v), setWhole: (v) => setWhole(v), setPiece: (v) => pickPiece(v), setDetail: (v) => setDetail(v),
    // (no Wet row on a `shot` page: the gate's pictures include the panel)
    ...(shot ? {} : { get wet() { return view.wet; }, setWet: (v: number) => setWet(v) }),
  },
});
function change(edit: (r: Recipe) => void, key: string) {
  const next = structuredClone(work);
  edit(next);
  if (validate(next).length) return;
  work = next;
  past.push(structuredClone(work), key, performance.now());
  inspector.sync(work);
  address();
  rebuild();
}
function restore(r: Recipe) { work = structuredClone(r); inspector.render(work); address(); rebuild(); }
function setLight(l: Lighting) { view.light = l; stage?.setLighting(l); inspector.sync(work); address(); }
function setLevel(l: string) { view.level = l; object?.setLevel(l === 'auto' ? 'auto' : Number(l)); inspector.sync(work); address(); stage?.render(); label(); }
function setShow(s: Show) { view.show = s; if (object && full) object.setShow(s); inspector.sync(work); address(); stage?.render(); }
function setWhole(on: boolean) { view.whole = on; stage?.setGroundCut(!on); inspector.sync(work); address(); }
function pickPiece(v: string) {
  if (v === 'row') return setKit(true);
  if (v !== 'first' && !kitOf(normalise(work)).some((k) => k.name === v)) { toast(`This rock has no piece called "${v}".`); inspector.sync(work); return; }
  setKit(false, v === 'first' ? '' : v);
}
/** Shows every piece of the recipe's kit in a row, or one piece (the first, or the one named). */
function setKit(on: boolean, piece = '') { view.kit = on; view.piece = on ? '' : piece; fresh = true; inspector.sync(work); address(); rebuild(true); }
/** How much of each level's triangle budget full builds spend from now on; what is shown is built again. */
function setDetail(v: string) { if (!(DETAILS as readonly string[]).includes(v)) return; view.detail = v as (typeof DETAILS)[number]; if (v !== '100%') gameDetail = v; inspector.sync(work); address(); gameButton(); rebuild(true); }
// "Game ready": the lighter rock at a press. It is the Detail menu's setting under another name: on, the last share
// under 100% that was chosen there (50% until one is); off, 100%.
let gameDetail = view.detail !== '100%' ? view.detail : '50%';
function toggleGame() { setDetail(view.detail === '100%' ? gameDetail : '100%'); toast(view.detail === '100%' ? 'Full detail' : `Game ready: ${view.detail} of each level's triangles`); }
/** The Game ready button shows whether it is on, and at what share. */
function gameButton() {
  const b = document.querySelector<HTMLButtonElement>('.topbar [data-game]');
  if (!b) return;
  const on = view.detail !== '100%';
  b.setAttribute('aria-pressed', String(on));
  b.querySelector('span')!.textContent = on ? `Game ready · ${view.detail}` : 'Game ready';
}
function setWet(v: number) { view.wet = Math.min(1, Math.max(0, Number(v) || 0)); object?.setWet(view.wet); inspector.sync(work); address(); stage?.render(); }
function setWire(on: boolean) { view.wire = on; object?.setWireframe(on); inspector.sync(work); address(); stage?.render(); }
function address() {
  if (shot) return;
  const q = new URLSearchParams({ rock: work.id });
  if (view.light !== 'studio') q.set('light', view.light);
  if (view.level !== 'auto') q.set('level', view.level);
  if (view.show !== 'lit') q.set('show', view.show);
  if (view.wet > 0) q.set('wet', String(view.wet));
  if (view.whole) q.set('whole', '');
  if (view.kit) q.set('kit', ''); else if (view.piece) q.set('piece', view.piece);
  if (view.detail !== '100%') q.set('detail', view.detail.replace('%', ''));
  const file = fileOf(work.id), edited = !file || minimalJson(file) !== minimalJson(work);
  history.replaceState(null, '', `?${q}${edited ? shareUrl(work, '') : ''}`);
}
function select(id: string) {
  const f = fileOf(id);
  if (!f) return false;
  if (shot) { location.search = `?rock=${encodeURIComponent(id)}&shot`; return true; }
  work = structuredClone(f);
  past.reset(structuredClone(work));
  fresh = true;
  full = null;
  inspector.render(work);
  mark();
  address();
  rebuild();
  return true;
}

// The list, grouped by kind, with a filter.
const list = $('list'), KIND_NAMES: Record<Kind, string> = { boulder: 'Boulders', cliff: 'Cliffs', outcrop: 'Outcrops', cave: 'Caves', dripstone: 'Dripstone', landform: 'Landforms', masonry: 'Worked stone' };
const items = new Map<string, HTMLButtonElement>();
for (const kind of KINDS) {
  const mine = entries.filter((r) => r.kind === kind);
  list.append(el('p', { className: 'kind' }, KIND_NAMES[kind], ...(mine.length ? [el('span', { textContent: String(mine.length) })] : [])));
  for (const r of mine) {
    const b = el('button', { className: 'item', textContent: r.name, type: 'button', onclick: () => select(r.id) });
    items.set(r.id, b);
    list.append(b);
  }
}
// Stone grounds (gravel, shingle, cobbles, scree) are not rocks but ground baked from rocks' stones: each opens on
// its own page, where it is laid over a land and walked.
const groundFiles = Object.values(import.meta.glob('../../../grounds/*/ground.json', { eager: true, import: 'default' }) as Record<string, { id: string; name: string }>).sort((a, b) => a.name.localeCompare(b.name));
if (groundFiles.length) {
  list.append(el('p', { className: 'kind' }, 'Stone ground', el('span', { textContent: String(groundFiles.length) })));
  for (const g of groundFiles) list.append(el('a', { className: 'item', textContent: g.name, href: `ground.html?scene=${g.id}` }));
}
const mark = () => { for (const [id, b] of items) b.setAttribute('aria-current', String(id === work.id)); };
const filter = $('filter') as HTMLInputElement;
filter.addEventListener('input', () => {
  const q = filter.value.trim().toLowerCase();
  let any = false;
  for (const [id, b] of items) { b.hidden = !!q && !fileOf(id)!.name.toLowerCase().includes(q); any ||= !b.hidden; }
  $('none-found').hidden = any || !q;
});
filter.addEventListener('keydown', (e) => { if (e.key === 'Escape') { filter.value = ''; filter.dispatchEvent(new Event('input')); filter.blur(); } e.stopPropagation(); });

// The top bar, the palette and the keys.
// "Export for game": the files a game ships, so that it never builds rock when it starts. Every piece of the recipe's
// kit is built in full at the Detail chosen and written as a GLB with its four levels of detail and their maps, and a
// kit gets its kit.json. They are the files the `crag` command writes and the adapter's loadRock() reads.
let exporting = false;
const download = async () => {
  if (exporting) { toast('Still exporting'); return; }
  exporting = true;
  const parts = kitOf(normalise(work)).length;
  toast(parts > 1 ? `Building ${parts} pieces for export…` : 'Building for export…');
  try {
    const reply = await new Promise<BuildReply>((resolve, reject) => {
      const worker = spawn();
      worker.onmessage = (e: MessageEvent<BuildReply>) => { worker.terminate(); if (e.data.error || !e.data.written) reject(new Error(e.data.error ?? 'nothing written')); else resolve(e.data); };
      worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
      worker.postMessage({ id: 0, recipe: work, quality: 'full', detail: detailNow(), files: true } satisfies BuildRequest);
    });
    let bytes = 0;
    for (const file of reply.written!) {
      const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.name.endsWith('.json') ? 'application/json' : 'model/gltf-binary' }));
      el('a', { href: url, download: file.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      bytes += file.bytes.length;
      // (a browser asked for many downloads at once drops some: one at a time, a moment apart)
      await new Promise((r) => setTimeout(r, 250));
    }
    const t = reply.triangles![0];
    toast(`${reply.written!.length} file${reply.written!.length > 1 ? 's' : ''}, ${(bytes / 1048576).toFixed(1)} MB; ${t.join(' / ')} triangles a piece at ${view.detail} detail`);
  } catch (e) { toast(`Nothing to export: ${e instanceof Error ? e.message : 'the build failed'}`); }
  exporting = false;
};
const doShare = async () => toast((await copy(shareUrl(work, location.href))) ? 'Link copied' : 'Could not copy');
const doCopy = async () => toast((await copy(minimalJson(work, 2))) ? 'Recipe copied' : 'Could not copy');
const doCode = async () => toast((await copy(codeSnippet(work))) ? 'Code copied' : 'Could not copy');
const shortcuts = createShortcuts();
$('stage').append(topBar([
  { label: 'Copy recipe', icon: 'copy', run: doCopy, title: 'Copy the recipe as JSON' },
  { label: 'Share', icon: 'link', run: doShare, title: 'Copy a link that carries this recipe' },
  { label: 'Code', icon: 'code', run: doCode, title: 'Copy a snippet that builds this rock in three.js' },
  { label: 'Game ready', icon: 'game', run: () => toggleGame(), key: 'game', title: 'Show the lighter, game-ready rock: each level of detail at the share of its triangles chosen in View, Detail (50% unless another is chosen). Press again for the full rock. Export writes whichever is shown.' },
  { label: 'Export', icon: 'down', run: download, key: 'export', title: 'Download the files a game ships: every piece as a GLB with its four levels of detail and maps (and kit.json for a kit), as shown: full, or game ready. A game loads these and builds nothing.' },
  { label: 'Keys', icon: 'help', run: () => shortcuts.toggle(), title: 'Keyboard shortcuts (?)' },
]));
gameButton();
const undo = () => { if (past.canUndo) restore(past.undo()); };
const redo = () => { if (past.canRedo) restore(past.redo()); };
const step = (d: number) => { const i = entries.findIndex((r) => r.id === work.id); if (entries.length) select(entries[(i + d + entries.length) % entries.length].id); };
const cycle = <T,>(all: readonly T[], now: T) => all[(all.indexOf(now) + 1) % all.length];
const palette = createPalette((): Command[] => [
  ...(forms?.commands() ?? []),
  ...entries.map((r) => ({ id: `rock:${r.id}`, title: r.name, group: 'Rock', run: () => { select(r.id); } })),
  ...LIGHTINGS.map((l, i) => ({ id: `light:${l}`, title: `Light: ${l}`, group: 'View', hint: String(i + 1), run: () => setLight(l) })),
  ...LEVELS.map((l) => ({ id: `level:${l}`, title: `Level of detail: ${l}`, group: 'View', run: () => setLevel(l) })),
  ...SHOWS.map((s) => ({ id: `show:${s}`, title: `Show: ${s}`, group: 'View', run: () => setShow(s) })),
  { id: 'wire', title: 'Wireframe on and off', group: 'View', hint: 'W', run: () => setWire(!view.wire) },
  { id: 'random', title: 'Randomise the seed', group: 'Recipe', hint: 'R', run: () => change((r) => { r.seed = Math.floor(Math.random() * 4294967296); }, 'seed') },
  { id: 'undo', title: 'Undo', group: 'Recipe', hint: '⌘Z', run: undo },
  { id: 'redo', title: 'Redo', group: 'Recipe', hint: '⇧⌘Z', run: redo },
  { id: 'copy', title: 'Copy the recipe', group: 'Recipe', run: doCopy },
  { id: 'share', title: 'Copy a share link', group: 'Recipe', run: doShare },
  { id: 'code', title: 'Copy code', group: 'Recipe', run: doCode },
  { id: 'export', title: 'Export (GLB files)', group: 'Recipe', run: download },
  { id: 'game', title: 'Game ready: lighter rock, on or off', group: 'View', run: () => toggleGame() },
  { id: 'keys', title: 'Keyboard shortcuts', group: 'Help', hint: '?', run: () => shortcuts.open() },
]);
addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); palette.toggle(); return; }
  if (palette.isOpen || shortcuts.isOpen) return;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod || e.altKey) return;
  const t = e.target as HTMLElement;
  if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
  const k = e.key;
  if (k === '?') shortcuts.toggle();
  else if (k === '/') { e.preventDefault(); filter.focus(); }
  else if (k === 'r' || k === 'R') change((r) => { r.seed = Math.floor(Math.random() * 4294967296); }, 'seed');
  else if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); step(1); }
  else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); step(-1); }
  else if (k >= '1' && k <= '5') setLight(LIGHTINGS[Number(k) - 1]);
  else if (k === 'l' || k === 'L') setLevel(cycle(LEVELS, view.level as (typeof LEVELS)[number]));
  else if (k === 'm' || k === 'M') setShow(cycle(SHOWS, view.show));
  else if (k === 'w' || k === 'W') setWire(!view.wire);
});
$('sheet').addEventListener('click', () => { const o = document.body.classList.toggle('sheet-open'); $('sheet').setAttribute('aria-expanded', String(o)); });

// The script API (window.cragStudio): what a script or an agent can do without touching the page.
const fieldOf = (path: string) => { const [layer, key] = path.split('.'); return key ? schema(work.kind)[layer as keyof ReturnType<typeof schema>]?.find((f) => f.key === key) : undefined; };
const api = {
  /** The ids of every rock in the list. */
  list: () => entries.map((r) => r.id),
  /** Picks a rock by id; resolves when its full build is drawn. */
  select: async (id: string) => { if (!select(id)) throw new Error(`No rock called "${id}".`); await whenBuilt(); },
  /** The recipe as it now stands (only what differs from the defaults). */
  recipe: () => minimalRecipe(work),
  /** Sets one field, "layer.key" or "seed"; resolves when the full build is drawn. */
  set: async (path: string, value: number | string | boolean) => {
    if (path !== 'seed' && !fieldOf(path)) throw new Error(`No field called "${path}".`);
    const before = minimalJson(work);
    change((r) => { if (path === 'seed') r.seed = Number(value); else { const [l, k] = path.split('.'); (r[l as Where & keyof Recipe] as unknown as Record<string, unknown>)[k] = value; } }, path);
    if (minimalJson(work) === before && String(value) !== String(path === 'seed' ? work.seed : (work as unknown as Record<string, Record<string, unknown>>)[path.split('.')[0]][path.split('.')[1]])) throw new Error(`"${value}" is not allowed for "${path}".`);
    await whenBuilt();
  },
  /** Which view the stage shows. Only 'piece' exists yet; 'kit' and 'canyon' come with their milestones. */
  setView: (name: string) => { if (name !== 'piece' && name !== 'kit') throw new Error(`The "${name}" view is not built yet.`); setKit(name === 'kit'); },
  /** The names of the pieces the recipe gives, and showing one of them by name; resolves when its full build is drawn. */
  pieces: () => kitOf(normalise(work)).map((k) => k.name),
  setPiece: async (name: string) => { if (!kitOf(normalise(work)).some((k) => k.name === name)) throw new Error(`No piece called "${name}".`); setKit(false, name); await whenBuilt(); },
  /** Turns the rock and moves the camera: turn and tilt in degrees, zoom in times the fitted view. Resolves after a frame is drawn. */
  /** A picture from inside a cave piece (or in front of a mouth): the eye 1.6 m above the floor at `z` along the
   * piece (0 its front, negative into it) and `lift` above its floor line, `x` to the side, looking down the
   * passage or to one side. Returns a PNG as a data address. */
  inside: (z: number, lift = 0, x = 0, turn = 0) => {
    if (!stage) return '';
    // (`turn` 0 looks down the passage, 1 a quarter turn to the left, -1 to the right)
    const ahead: [number, number] = turn > 0 ? [-6, 0] : turn < 0 ? [6, 0] : [0, -6];
    stage.lookFrom([x, 1.6 + lift, z], [x + ahead[0], 1.5 + lift, z + ahead[1]]);
    return stage.canvas.toDataURL('image/png');
  },
  look: (v: { turn?: number; tilt?: number; zoom?: number }) => new Promise<void>((resolve) => {
    stage?.setView({ turn: v.turn === undefined ? undefined : (v.turn * Math.PI) / 180, tilt: v.tilt === undefined ? undefined : (v.tilt * Math.PI) / 180, zoom: v.zoom });
    stage?.setIdleTurn(false);
    requestAnimationFrame(() => { stage?.render(); resolve(); });
  }),
  setLight: (l: Lighting) => setLight(l),
  setLevel: (l: number | 'auto') => setLevel(String(l)),
  /** The level switch: 'detailed', 'near' or 'far' (and which level far is), and the rock seen from that form's range. */
  form: () => forms?.form() ?? 'detailed', setForm: async (f: Form, far?: 2 | 3) => { if (far) forms?.setFar(far); forms?.set(f); await whenBuilt(); },
  setAtDistance: (on: boolean) => { forms?.setAtDistance(on); stage?.render(); return forms?.range() ?? 0; },
  setShow: (s: Show) => setShow(s),
  /** How wet the lit rock looks, 0 (dry, as baked) to 1 (soaked); kept for every rock shown after. */
  setWet: (v: number) => setWet(v),
  /** Builds the recipe in full now; resolves with its figures. */
  build: async () => { rebuild(true); await whenBuilt(); return api.stats(); },
  whenBuilt: async () => { await whenBuilt(); },
  /** The full build's figures, or null while there is none for the recipe as it stands. */
  stats: () => {
    const f = full?.recipe === keyNow() ? full : null;
    if (!f) return null;
    const levels = f.rock.pieces[0].levels;
    return {
      id: work.id, size: f.rock.size, blocks: f.rock.facts.blocks, triangles: levels.map((l) => l.triangles), maps: levels.map((l) => l.maps?.size ?? 0),
      closed: f.reply.closed ?? [], outline: f.reply.outline ?? [], fingerprint: f.reply.fingerprint ?? '', glbBytes: f.reply.glb?.length ?? 0, buildMs: f.reply.ms ?? 0,
      drawn: stage?.stats() ?? null, error: failure,
    };
  },
  /** The stage as a PNG data URL, drawn now. */
  screenshot: () => { stage?.render(); return stage?.canvas.toDataURL('image/png') ?? ''; },
  /** The GLB of the full build. */
  exportGLB: async () => (await whenBuilt()).reply.glb!,
  /** How much of each level's triangle budget full builds and exports spend, as the Detail menu names it ('50%'). */
  details: DETAILS, setDetail: async (v: string) => { setDetail(v); await whenBuilt(); },
  /** The kinds of rock a shape can be given, and giving the rock shown one (by the id of the recipe it is taken from). */
  rockTypes: () => rockTypes, rockOf: () => rockOf(work), setRock: async (id: string) => { setRock(id); await whenBuilt(); },
  /** Turns Game ready on or off, as its button does; resolves when the rock shown is built. */
  setGameReady: async (on: boolean) => { if ((view.detail !== '100%') !== on) toggleGame(); await whenBuilt(); },
};
(window as unknown as { cragStudio: typeof api }).cragStudio = api;

if (!stage) $('stage').append(el('p', { className: 'none', textContent: 'This browser has no WebGPU, so the rock is not shown. The recipes are still listed.' }));
if (!entries.length) $('stage').append(el('p', { className: 'none', textContent: 'No rocks yet: add rocks/<kind>/<id>/recipe.json.' }));
inspector.render(work);
mark();
rebuild(shot);
if (shot) whenBuilt().then(() => { stage?.render(); (window as unknown as { __ready: boolean }).__ready = true; }, () => { (window as unknown as { __ready: boolean; __failed: string }).__failed = failure; });
