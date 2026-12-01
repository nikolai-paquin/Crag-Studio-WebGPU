// Building off the page's own thread, so a slider never stalls: a recipe comes in, the built rock goes back (its
// arrays handed over, not copied). A full build also writes the GLB and the rock's checks, since both are wanted
// for the label and neither should hold up a frame.
import { build, buildWith, closed, fingerprint, kitOf, normalise, silhouette, type BakedShare, type BakeTask, type BuildOptions, type Recipe, type Rock } from '@crag/core';
import { exportGLB, GLB_BUDGET, kitEntry, kitFile } from '@crag/export';

export interface BuildRequest { id: number; recipe: Recipe; quality: 'preview' | 'full';
  /** Which piece of the recipe's kit to build (the first if not given), or '*' for every piece, to show as a row. */
  piece?: string;
  /** How much of each level's triangle budget a full build spends, 0.05 to 1 (1 if not given). */
  detail?: number;
  /** Asks for the files a game ships, not for something to show: every piece of the recipe's kit as a GLB with its
   * levels of detail and maps, and kit.json where there is more than one piece. */
  files?: boolean }
export interface BuildReply {
  id: number; error?: string; rock?: Rock; ms?: number;
  /** With every piece asked for: the pieces after the first, and where each of them all stands along the row, metres. */
  others?: Rock[]; places?: number[];
  /** A cave's pieces stand one behind another: how far back each goes, metres along z, and how far up. */
  back?: number[]; up?: number[];
  /** A full build only: the GLB, the rock's fingerprint, and for each level whether it is closed and how well it keeps level 0's outline. */
  glb?: Uint8Array; fingerprint?: string; closed?: boolean[]; outline?: number[];
  /** Answering a request for files: each file's name and bytes, and the triangles of each piece's levels. */
  written?: { name: string; bytes: Uint8Array }[]; triangles?: number[][];
}

// A full build's bake is shared out among workers of this worker's own (bake-worker.ts), as many as the machine has
// cores to spare, at most eight. The bytes are the same as a plain build's (core's buildWith()); only the wait is
// shorter. Where a worker cannot start workers of its own, the build is done here as before.
const cores = Math.max(1, Math.min(8, ((self as unknown as { navigator?: { hardwareConcurrency?: number } }).navigator?.hardwareConcurrency ?? 2) - 1));
type Hand = { worker: Worker; busy: boolean };
let hands: Hand[] | null = null;
const waiting: { task: BakeTask; done: (part: BakedShare) => void; fail: (e: Error) => void }[] = [];
const deal = () => {
  for (const hand of hands ?? []) {
    if (hand.busy || !waiting.length) continue;
    const job = waiting.shift()!;
    hand.busy = true;
    hand.worker.onmessage = (e: MessageEvent<{ part?: BakedShare; error?: string }>) => { hand.busy = false; if (e.data.part) job.done(e.data.part); else job.fail(new Error(e.data.error ?? 'A share of the bake failed.')); deal(); };
    hand.worker.onerror = (e) => { hand.busy = false; job.fail(new Error(e.message || 'A bake worker stopped.')); deal(); };
    hand.worker.postMessage({ id: 0, task: job.task });
  }
};
const shared = (tasks: BakeTask[]) => Promise.all(tasks.map((task) => new Promise<BakedShare>((done, fail) => { waiting.push({ task, done, fail }); }))).finally(() => {});
const full = async (recipe: Recipe, options: BuildOptions): Promise<Rock> => {
  if (hands === null) {
    try { hands = typeof Worker === 'function' && cores > 1 ? Array.from({ length: cores }, () => ({ worker: new Worker(new URL('./bake-worker.ts', import.meta.url), { type: 'module' }), busy: false })) : []; } catch { hands = []; }
  }
  if (!hands.length) return build(recipe, options);
  // (twice as many shares as workers, so that one slow share does not hold a worker idle at the end)
  return buildWith(recipe, options, (tasks) => { const all = shared(tasks); deal(); return all; }, cores * 2);
};

const scope = self as unknown as { postMessage(message: BuildReply, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<BuildRequest>) => void) | null };
scope.onmessage = async (e) => {
  const { id, recipe, quality, piece, detail } = e.data;
  try {
    if (e.data.files) {
      // (the same files the `crag` command writes: one GLB a piece, named after it, and the kit's own file)
      const whole = normalise(recipe), parts = kitOf(whole), written: { name: string; bytes: Uint8Array }[] = [], entries = [], triangles: number[][] = [];
      for (const part of parts) {
        const rock = await full(recipe, { piece: part.name, detail });
        written.push({ name: `${rock.pieces[0].name}.glb`, bytes: (await exportGLB(rock, recipe, { most: GLB_BUDGET[rock.size] })).glb });
        entries.push(kitEntry(part, rock));
        triangles.push(rock.pieces[0].levels.map((l) => l.triangles));
      }
      if (parts.length > 1) written.push({ name: 'kit.json', bytes: new TextEncoder().encode(JSON.stringify(kitFile(whole, entries), null, 2)) });
      scope.postMessage({ id, written, triangles }, written.map((w) => w.bytes.buffer as ArrayBuffer));
      return;
    }
    const started = performance.now(), kit = kitOf(normalise(recipe)), row = piece === '*' && kit.length > 1;
    const whole = { quality, piece: row || piece === '*' ? undefined : piece, detail };
    const rock = quality === 'full' ? await full(recipe, whole) : build(recipe, whole);
    const reply: BuildReply = { id, rock, ms: performance.now() - started };
    if (row) {
      // (walls and the cap where they were cut from the formation, so each joins the next; the nose against the
      // cap's end; the corner by itself, a little apart)
      reply.others = [];
      for (const k of kit.slice(1)) reply.others.push(quality === 'full' ? await full(recipe, { quality, piece: k.name, detail }) : build(recipe, { quality, piece: k.name, detail }));
      const joined = kit.filter((k) => !k.turned), width = normalise(recipe).form.width, end = joined[joined.length - 1].at;
      reply.places = kit.map((k) => (k.role === 'corner' ? end + 2.6 * width : k.turned ? end + 0.94 * width : k.at));
      // (dripstone: the hanging forms lifted to the height of a roof, so that they hang in view above the floor)
      if (recipe.kind === 'dripstone') { const form = normalise(recipe).form; reply.up = kit.map((k) => (k.role === 'stalactite' || k.role === 'fringe' ? 1.3 * form.height : 0)); }
      if (recipe.kind === 'cave') {
        // (a cave: the straight-through pieces joined into one passage from mouth to end, each a depth behind the
        // last and standing as high as the rises before it have climbed; the bends and the fork by themselves to one side)
        const form = normalise(recipe).form, through = kit.filter((k) => !['bend-left', 'bend-right', 'fork'].includes(k.role));
        let climbed = 0;
        const at = new Map(through.map((k, i) => { const here = [0, -i * form.depth, climbed]; if (k.role === 'rise') climbed += 0.5 * form.height; return [k.name, here] as const; }));
        let aside = 0;
        const where = kit.map((k) => at.get(k.name) ?? [(++aside + 1) * 3.4 * form.width, 0, 0]);
        reply.places = where.map((w) => w[0]); reply.back = where.map((w) => w[1]); reply.up = where.map((w) => w[2]);
      }
    }
    const transfer: Transferable[] = [];
    if (quality === 'full') {
      const levels = rock.pieces[0].levels;
      reply.fingerprint = fingerprint(rock);
      reply.closed = levels.map((l) => closed(l).ok);
      reply.outline = levels.map((l) => silhouette(levels[0], l));
      reply.glb = (await exportGLB(rock, recipe, { most: GLB_BUDGET[rock.size] })).glb;
      transfer.push(reply.glb.buffer as ArrayBuffer);
    }
    for (const one of [rock, ...(reply.others ?? [])]) for (const p of one.pieces) for (const l of p.levels) {
      for (const a of [l.positions, l.normals, l.tangents, l.uvs, l.indices, l.weld, l.colours, l.maps?.colour, l.maps?.normal, l.maps?.orm, l.maps?.height]) if (a) transfer.push(a.buffer as ArrayBuffer);
    }
    scope.postMessage(reply, transfer);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) }, []);
  }
};
