// The recipe: a small JSON description of a rock (under 2 KB), versioned, with a seed and five layers.
//   form     what piece is cut from the rock mass, and how large
//   fabric   how this rock is built: its beds and its joints
//   break    what has fallen away
//   weather  rounding and cracks
//   surface  its colours
// Every field is described once, in the schema below. The defaults, the validator, normalise() and the studio's
// sliders are all read from that schema, so a new field is added in one place (plus docs/RECIPE.md).
// The schema machinery (FieldSpec, defaults, validate, normalise) follows Foliage's recipe.ts (same author, MIT).
//
// Fields are added as the milestone that makes them do something arrives; none is listed here that has no effect.

export const RECIPE_VERSION = 1;
export const KINDS = ['boulder', 'cliff', 'outcrop', 'cave', 'dripstone', 'landform', 'masonry'] as const;
export type Kind = (typeof KINDS)[number];
export const LAYERS = ['form', 'fabric', 'break', 'weather', 'surface'] as const;
export type Layer = (typeof LAYERS)[number];

/** One recipe field: what it is called, what it holds and its allowed range. Also drives a slider in the studio. */
export interface FieldSpec {
  key: string;
  /** 'number' any decimal; 'int' a whole number; 'colour' a '#rrggbb' string; 'enum' one of `options`; 'bool' true or false. */
  type: 'number' | 'int' | 'colour' | 'enum' | 'bool';
  min?: number;
  max?: number;
  options?: readonly string[];
  default: number | string | boolean;
}

/** The piece: its size in metres (the rock is built of whole blocks, so it comes out within about a block of this)
 * and how far it reaches below the ground line. */
export interface Form { width: number; height: number; depth: number; bury: number;
  /** A cliff piece only: how far its face leans back, degrees, and how much it stands forward and back in broad swells. */
  batter?: number; relief?: number;
  /** A landform or masonry: which shape it is (see SHAPES and WORKS below). */
  shape?: string;
  /** A landform only. `lean`: how far a fin or a slab leans from upright, degrees. `undercut`: how far the foot is
   * cut back (a sea notch, a river's cut, a shelter). `overhang`: how far a face leans forward toward its top.
   * `bench`: how far a face steps back part way up, leaving a ledge. `gully`: how deep a cleft runs down a face
   * (a chimney, a pour-off). `curve`: a face's line in plan, -1 an inward corner (an alcove), 1 a buttress.
   * `hole`: how large the opening of an arch is, or the hollow of a geode. */
  lean?: number; undercut?: number; overhang?: number; bench?: number; gully?: number; curve?: number; hole?: number;
  /** A cliff: how many different wall pieces the recipe gives. A boulder or a landform: how many different stones
   * of the one recipe, each from a seed of its own (a set to scatter). With more than one it is a kit: the walls, whose
   * ends are joints made to stand against a neighbour, a cap for the rim of a face, a nose whose ends turn back into
   * the hill, and a corner for an outward bend. */
  variants?: number;
  /** A cliff kit only (variants above 1, not columnar rock), 1 to 4: how many rows of a tall face it gives pieces
   * for. Each row above the first has walls, a nose and a corner of its own ("wall-a@1" and so on), cut from the same
   * rock three quarters of a height higher and a third of a depth further back, which is where standLine() stands
   * that row: the beds, joints and colour bands run on from row to row. */
  tiers?: number;
  /** Dripstone only: how many growths run together in each piece. 1 gives the single growths (a stalagmite, a
   * stalactite, a column); 2 to 4 gives a cluster and a fringe of that many. */
  group?: number;
  /** An outcrop only: how much narrower it is at its top than at the ground, 0 (a straight-sided stack) to 1 (a point). */
  taper?: number;
  /** A crag plinth only: how high the crag's top stands under the wall, metres above the ground line (on average),
   * and how far it rises and falls along the wall, 0 (level) to 1. */
  rock?: number; rockVary?: number }
/** Beds (their thickness, how unequal, their tilt and the compass line they tilt about) and two sets of steep joints
 * (their spacings, the angle between the sets, how irregular). Lengths in metres, angles in degrees. */
export interface Fabric { beds: number; bedVary: number; dip: number; strike: number; jointA: number; jointB: number; jointAngle: number; jointVary: number;
  /** How far the beds and joints wander from flat planes, 0..1. */
  wander: number;
  /** How often a joint is really there between two blocks, 0..1: at 1 every joint runs through; lower, blocks join
   * into larger pieces of many shapes. */
  persist: number;
  /** How far the steep joints lean from upright, degrees (each set its own way). */
  lean: number;
  /** Columnar rock (basalt): the width of its columns, metres. 0, the usual, is rock without columns. With columns
   * the two joint sets are not used; `beds` is how far apart the columns break across, and `dip` tilts them. */
  columns?: number;
  /** How far from a perfect honeycomb the columns are, 0..1. */
  columnVary?: number }
/** What has fallen away: the share of outer blocks lost, how many blocks deep the loss may reach, how rough a
 * broken face is, how many corners are broken off by flat cuts and how deep those cuts go. */
export interface Break { loss: number; depth: number; rough: number; chips: number; chipDepth: number }
/** The shapes a landform may be (shape.ts says what each is). */
export const SHAPES = ['stack', 'spire', 'fin', 'ledge', 'dome', 'pavement', 'arch', 'hoodoo', 'cone', 'face', 'cluster', 'split', 'column', 'column-length', 'flowstone', 'curtain', 'terrace', 'crystals', 'geode', 'pools', 'grooves', 'bluehole', 'blowhole', 'pillows', 'tube', 'chimneys', 'armour', 'shell'] as const;
/** The pieces of worked stone (masonry.ts). `kit` gives a wall, a corner, a tower, a battlement, a slit and a gate from one recipe. */
export const WORKS = ['kit', 'wall', 'corner', 'tower', 'battlement', 'slit', 'gate', 'ruin', 'steps', 'paving', 'bridge', 'plinth', 'crag-plinth'] as const;
/** Rounding of outer edges and corners, how far the joints have opened into cracks, and how far soft beds stand back. */
export interface Weather { round: number; open: number; recess: number;
  /** How far the rock has been dissolved by water, as limestone is: joints widened into clefts, and on a cliff's
   * face runnels cut down it. */
  solution?: number;
  /** A landform: rounded hollows eaten into the rock, from pits a hand across to bowls (the honeycomb of sandstone,
   * a riverbed's potholes). And `flutes`: grooves run down it by water, as on clay slopes and limestone. */
  hollows?: number; flutes?: number;
  /** A landform in the sea or a stream: `borings`, the small pits that urchins, piddocks and sponges bore into rock
   * between the tides (they are in the maps, not the mesh); `scallops`, the shallow dished cups that flowing water
   * cuts side by side into a wall or a floor. */
  borings?: number; scallops?: number;
  /** How far each block has weathered into a rounded stone of its own, as granite's do in a tor: the joints between
   * blocks open into rounded clefts, widest at the surface (spheroidal weathering). */
  corestone?: number }
/** The rock's two colours, how much beds and blocks differ in tint, how strong the fine bands along the beds are,
 * and how much dark staining runs down its steep faces. */
export interface Surface { colour: string; colourDark: string; tintVary: number; bands: number; stain: number;
  /** How speckled with crystals the rock is, as granite is: dark and pale grains a centimetre or so across. */
  speckle?: number;
  /** How much smoother than plain stone the surface is, as slate's cleaved faces are. */
  sheen?: number;
  /** How pitted the surface is with small hollows, as limestone and vesicular basalt are. */
  pits?: number;
  /** How much lichen grows on the rock: colonies of crust of several species (lichen.ts), more on open faces and tops
   * than in hollows, under overhangs or near the ground. `lichenSize`: about how far apart the colonies are, metres
   * (drawn no smaller than a piece's maps can hold). */
  lichen?: number; lichenSize?: number;
  /** Ice: how far the rock lets light through, 0 (opaque, as all rock) to 1. The built rock carries it (`Rock.clear`),
   * so the adapter draws it clear and the exporter writes the glTF extensions for it; its maps are pale blue where
   * it is solid and milky where it is bubbly or cracked. */
  clear?: number;
  /** Covers, each 0 (none) to 1: moss on tops and in damp hollows; snow lying on what faces up; a wet darkening; dark
   * desert varnish on old steep faces; a pale salt crust low down; soot. `waterline` is the height, metres above the
   * ground line, to which the rock stands in water: dark below, with a pale line at it (0 for none). */
  moss?: number; snow?: number; wet?: number; varnish?: number; salt?: number; soot?: number; waterline?: number;
  /** Covers of rock in the sea. `tide` is the height of high water, metres above the ground line (which is then low
   * water); with it the covers below lie in the bands they do on a shore, and without it (0) all over, as on rock
   * that is always under water. `splash`: the black band of lichen just above high water. `barnacles`: a pale crust
   * in the upper shore. `mussels`: a blue-black band below the barnacles. `algae`: a green film on what faces up and
   * brown weed low down. `coralline`: the pink-white crusts of low and shaded rock. `silt`: fine pale mud settled on
   * whatever faces up. `crust`: the black knobbly iron and manganese crust of the deep sea floor. */
  tide?: number; splash?: number; barnacles?: number; mussels?: number; algae?: number; coralline?: number; silt?: number; crust?: number;
  /** Veins: sheets of another mineral cutting through the rock, how many (0 none to 1) and in what colour; with
   * `ore` they shine as metal does. */
  veins?: number; veinColour?: string; ore?: number;
  /** What the rock is made of that shows on its skin: `pebbles` set in it (conglomerate); bands `fold`ed as gneiss's
   * are; `crossBed`, the sweeping tilted laminae of dune sandstone; `ropes`, the ropy skin of pahoehoe lava; `flint`,
   * dark nodules in lines along the beds (chalk). */
  pebbles?: number; fold?: number; crossBed?: number; ropes?: number; flint?: number;
  /** Masonry, a crag plinth only: the colours of the rock the wall stands on (the recipe's `colour` and `colourDark`
   * are the worked stone's). */
  rockColour?: string; rockDark?: string }

export interface Recipe {
  version: number; id: string; name: string; kind: Kind; seed: number;
  form: Form; fabric: Fabric; break: Break; weather: Weather; surface: Surface;
}

export const num = (key: string, min: number, max: number, def: number): FieldSpec => ({ key, type: 'number', min, max, default: def });
export const int = (key: string, min: number, max: number, def: number): FieldSpec => ({ key, type: 'int', min, max, default: def });
export const colour = (key: string, def: string): FieldSpec => ({ key, type: 'colour', default: def });

const SURFACE = [colour('colour', '#9a6a4c'), colour('colourDark', '#5b4033'), num('tintVary', 0, 1, 0.35), num('bands', 0, 1, 0.5), num('stain', 0, 1, 0.5),
  num('speckle', 0, 1, 0), num('sheen', 0, 1, 0), num('pits', 0, 1, 0), num('lichen', 0, 1, 0), num('lichenSize', 0.03, 0.6, 0.14), num('clear', 0, 1, 0),
  num('moss', 0, 1, 0), num('snow', 0, 1, 0), num('wet', 0, 1, 0), num('varnish', 0, 1, 0), num('salt', 0, 1, 0), num('soot', 0, 1, 0), num('waterline', 0, 12, 0),
  num('tide', 0, 12, 0), num('splash', 0, 1, 0), num('barnacles', 0, 1, 0), num('mussels', 0, 1, 0), num('algae', 0, 1, 0), num('coralline', 0, 1, 0), num('silt', 0, 1, 0), num('crust', 0, 1, 0),
  num('veins', 0, 1, 0), colour('veinColour', '#e8e2d2'), num('ore', 0, 1, 0), num('pebbles', 0, 1, 0), num('fold', 0, 1, 0), num('crossBed', 0, 1, 0), num('ropes', 0, 1, 0), num('flint', 0, 1, 0)];
const pick = (key: string, options: readonly string[], def: string): FieldSpec => ({ key, type: 'enum', options, default: def });
const SCHEMA: Record<Kind, { readonly [L in Layer]: readonly FieldSpec[] }> = {
  // A boulder: one fallen block or a few, its corners broken and worn.
  boulder: {
    form: [num('width', 0.05, 12, 1.6), num('height', 0.05, 12, 1.1), num('depth', 0.05, 12, 1.3), num('bury', 0, 3, 0.15), int('variants', 1, 4, 1)],
    fabric: [num('beds', 0.05, 4, 0.5), num('bedVary', 0, 1, 0.5), num('dip', 0, 85, 8), num('strike', 0, 180, 20),
      num('jointA', 0.1, 6, 1.3), num('jointB', 0.1, 6, 1.6), num('jointAngle', 50, 90, 80), num('jointVary', 0, 1, 0.5), num('wander', 0, 1, 0.6), num('persist', 0, 1, 0.3), num('lean', 0, 25, 6), num('columns', 0, 2, 0), num('columnVary', 0, 1, 0.5)],
    break: [num('loss', 0, 1, 0.15), int('depth', 1, 3, 1), num('rough', 0, 1, 0.4), int('chips', 0, 24, 12), num('chipDepth', 0, 1, 0.5)],
    weather: [num('round', 0, 1, 0.3), num('open', 0, 1, 0.3), num('recess', 0, 1, 0.2), num('solution', 0, 1, 0), num('corestone', 0, 1, 0)],
    surface: SURFACE,
  },
  // An outcrop: rock in place standing out of the ground (a knob, a tor), a stack of blocks narrower toward its top,
  // rooted well below the ground line so that it can stand on a slope.
  outcrop: {
    form: [num('width', 1, 12, 7), num('height', 1, 12, 5), num('depth', 1, 12, 5), num('bury', 0, 4, 1.2), num('taper', 0, 1, 0.55)],
    fabric: [num('beds', 0.05, 4, 1.2), num('bedVary', 0, 1, 0.3), num('dip', 0, 85, 3), num('strike', 0, 180, 20),
      num('jointA', 0.1, 6, 2.2), num('jointB', 0.1, 6, 2.6), num('jointAngle', 50, 90, 80), num('jointVary', 0, 1, 0.3), num('wander', 0, 1, 0.5), num('persist', 0, 1, 0.75), num('lean', 0, 25, 5), num('columns', 0, 2, 0), num('columnVary', 0, 1, 0.5)],
    break: [num('loss', 0, 1, 0.3), int('depth', 1, 3, 2), num('rough', 0, 1, 0.3), int('chips', 0, 24, 0), num('chipDepth', 0, 1, 0.3)],
    weather: [num('round', 0, 1, 0.9), num('open', 0, 1, 0.5), num('recess', 0, 1, 0.3), num('solution', 0, 1, 0), num('corestone', 0, 1, 0.6)],
    surface: SURFACE,
  },
  // A cave: a length of passage with the rock round it, seen from within (cave.ts). Its width and height are the
  // passage's own, its depth the length of each piece, its bury the thickness of rock under the floor. One recipe
  // gives a mouth, a tunnel and an end. Only the fields that shape a passage are listed.
  cave: {
    form: [num('width', 1.5, 10, 4.5), num('height', 1.5, 8, 3.2), num('depth', 4, 12, 8), num('bury', 0.3, 2, 0.8)],
    fabric: [num('beds', 0.2, 4, 0.9)],
    break: [num('rough', 0, 1, 0.3)],
    weather: [num('recess', 0, 1, 0.5), num('solution', 0, 1, 0.6)],
    surface: SURFACE,
  },
  // Dripstone: the stone that grows where water drips in a cave (dripstone.ts). Its width is one stalagmite's at its
  // foot and its height one stalagmite's; a recipe gives a stalagmite, a stalactite and a column, or with `group` a
  // cluster and a fringe. It has no beds or joints, so no fabric and no weathering: `rough` is how ringed and lumpy it is.
  dripstone: {
    form: [num('width', 0.15, 3, 0.7), num('height', 0.3, 6, 2.2), num('bury', 0.05, 1, 0.3), int('group', 1, 4, 1)],
    fabric: [],
    break: [num('rough', 0, 1, 0.6)],
    weather: [],
    surface: SURFACE,
  },
  // A landform: rock in a shape of its own (shape.ts): a stack, a spire, a fin, an arch, a face with an overhang or
  // a notch, a heap of stones, a length of column, and the rest. It has beds and two sets of joints as other rock
  // has, shown as ledges, steps and clefts on whatever shape it is.
  landform: {
    form: [pick('shape', SHAPES, 'stack'), num('width', 0.03, 16, 5), num('height', 0.01, 16, 6), num('depth', 0.03, 16, 4), num('bury', 0, 4, 0.8), num('taper', 0, 1, 0.4), num('lean', 0, 60, 0),
      num('undercut', 0, 1, 0), num('overhang', 0, 1, 0), num('bench', 0, 1, 0), num('gully', 0, 1, 0), num('curve', -1, 1, 0), num('hole', 0, 1, 0.5), int('group', 1, 12, 1), int('variants', 1, 4, 1)],
    fabric: [num('beds', 0.03, 4, 0.8), num('bedVary', 0, 1, 0.6), num('dip', 0, 85, 3), num('strike', 0, 180, 20), num('jointA', 0.1, 6, 1.8), num('jointB', 0.1, 6, 2.2), num('jointAngle', 50, 90, 80), num('jointVary', 0, 1, 0.6), num('wander', 0, 1, 0.7), num('persist', 0, 1, 0.5)],
    break: [num('loss', 0, 1, 0.3), num('rough', 0, 1, 0.4)],
    weather: [num('round', 0, 1, 0.5), num('open', 0, 1, 0.4), num('recess', 0, 1, 0.4), num('hollows', 0, 1, 0), num('flutes', 0, 1, 0), num('borings', 0, 1, 0), num('scallops', 0, 1, 0)],
    surface: SURFACE,
  },
  // Worked stone (masonry.ts): walls of cut blocks laid in courses, each course breaking joint with the one below.
  // `beds` is the height of a course, `jointA` the length of a stone, `depth` the wall's thickness.
  masonry: {
    form: [pick('shape', WORKS, 'kit'), num('width', 0.5, 16, 6), num('height', 0.2, 12, 4), num('depth', 0.2, 6, 1.2), num('bury', 0, 2, 0.4), num('batter', 0, 20, 0), num('rock', 0, 10, 1.2), num('rockVary', 0, 1, 0.5)],
    fabric: [num('beds', 0.08, 1.2, 0.35), num('bedVary', 0, 1, 0.2), num('jointA', 0.15, 3, 0.7), num('jointVary', 0, 1, 0.4)],
    break: [num('loss', 0, 1, 0.1), num('rough', 0, 1, 0.3)],
    weather: [num('round', 0, 1, 0.3), num('open', 0, 1, 0.5)],
    surface: [...SURFACE, colour('rockColour', '#8a8478'), colour('rockDark', '#4f4a42')],
  },
  // A cliff piece: a length of wall with its face at z = 0 looking along +z, its back and foot in the ground.
  cliff: {
    form: [num('width', 4, 16, 10), num('height', 2, 12, 7), num('depth', 1, 6, 3), num('bury', 0, 3, 0.6), num('batter', 0, 30, 5), num('relief', 0, 1, 0.7), int('variants', 1, 4, 1), int('tiers', 1, 4, 1)],
    fabric: [num('beds', 0.05, 4, 1.5), num('bedVary', 0, 1, 0.9), num('dip', 0, 85, 2), num('strike', 0, 180, 4),
      num('jointA', 0.1, 6, 2.2), num('jointB', 0.1, 6, 1.3), num('jointAngle', 50, 90, 82), num('jointVary', 0, 1, 0.9), num('wander', 0, 1, 0.8), num('persist', 0, 1, 0.55), num('lean', 0, 25, 4), num('columns', 0, 2, 0), num('columnVary', 0, 1, 0.5)],
    break: [num('loss', 0, 1, 0.25), int('depth', 1, 3, 2), num('rough', 0, 1, 0.6), int('chips', 0, 24, 0), num('chipDepth', 0, 1, 0.3)],
    weather: [num('round', 0, 1, 0.7), num('open', 0, 1, 0.8), num('recess', 0, 1, 0.3), num('solution', 0, 1, 0), num('corestone', 0, 1, 0)],
    surface: SURFACE,
  },
};

/** Every field of a kind's recipe, layer by layer. */
export const schema = (kind: Kind) => SCHEMA[kind];

const isKind = (k: unknown): k is Kind => typeof k === 'string' && (KINDS as readonly string[]).includes(k);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const fits = (f: FieldSpec, v: unknown) => {
  if (f.type === 'colour') return typeof v === 'string' && COLOUR.test(v);
  if (f.type === 'bool') return typeof v === 'boolean';
  if (f.type === 'enum') return typeof v === 'string' && (f.options ?? []).includes(v);
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  if (f.type === 'int' && !Number.isInteger(v)) return false;
  return v >= (f.min ?? -Infinity) && v <= (f.max ?? Infinity);
};
const expects = (f: FieldSpec) =>
  f.type === 'colour' ? 'a colour like #9a6a4c' : f.type === 'bool' ? 'true or false' : f.type === 'enum' ? `one of ${(f.options ?? []).join(', ')}`
    : `${f.type === 'int' ? 'a whole number' : 'a number'} from ${f.min} to ${f.max}`;

/** A full recipe of a kind with every field at its default. */
export function defaults(kind: Kind): Recipe {
  const layer = (fields: readonly FieldSpec[]) => Object.fromEntries(fields.map((f) => [f.key, f.default]));
  const s = schema(kind);
  return { version: RECIPE_VERSION, id: kind, name: kind.charAt(0).toUpperCase() + kind.slice(1), kind, seed: 1,
    ...Object.fromEntries(LAYERS.map((l) => [l, layer(s[l])])) } as unknown as Recipe;
}

/** What is wrong with a recipe, in plain English; an empty list when it is valid. Missing fields are not errors
 * (normalise() fills them in); unknown or out-of-range ones are. */
export function validate(input: unknown): string[] {
  const out: string[] = [];
  if (!isObject(input)) return ['The recipe must be a JSON object.'];
  if (input.version !== RECIPE_VERSION) out.push(`"version" must be ${RECIPE_VERSION}.`);
  if (typeof input.id !== 'string' || !ID.test(input.id)) out.push('"id" must be lower-case words joined by hyphens, like "red-boulder".');
  if (typeof input.name !== 'string' || !input.name.trim()) out.push('"name" must be a non-empty string.');
  if (!isKind(input.kind)) return [...out, `"kind" must be one of ${KINDS.join(', ')}.`];
  if (!Number.isInteger(input.seed) || (input.seed as number) < 0 || (input.seed as number) > 4294967295) out.push('"seed" must be a whole number from 0 to 4294967295.');
  const s = schema(input.kind);
  const known = new Set<string>(['version', 'id', 'name', 'kind', 'seed', ...LAYERS]);
  for (const k of Object.keys(input)) if (!known.has(k)) out.push(`Unknown field "${k}".`);
  for (const l of LAYERS) {
    const layer = input[l];
    if (layer === undefined) continue;
    if (!isObject(layer)) { out.push(`"${l}" must be an object.`); continue; }
    for (const [k, v] of Object.entries(layer)) {
      const f = s[l].find((x) => x.key === k);
      if (!f) out.push(`Unknown field "${l}.${k}".`);
      else if (!fits(f, v)) out.push(`"${l}.${k}" must be ${expects(f)}.`);
    }
  }
  return out;
}

/** The recipe with every missing field filled in from the defaults. Throws (with validate()'s list) if it is not valid. */
export function normalise(input: unknown): Recipe {
  const problems = validate(input);
  if (problems.length) throw new Error(`Not a valid recipe:\n- ${problems.join('\n- ')}`);
  const r = input as Record<string, unknown> & { kind: Kind }, d = defaults(r.kind) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { version: RECIPE_VERSION, id: r.id, name: r.name, kind: r.kind, seed: r.seed };
  for (const l of LAYERS) out[l] = { ...(d[l] as object), ...((r[l] as object) ?? {}) };
  return out as unknown as Recipe;
}

/** The size class a piece is budgeted by, from its largest dimension in metres. */
export type SizeClass = 'stone' | 'boulder' | 'block' | 'cliff';
export const sizeClass = (r: Recipe): SizeClass => { if (r.kind === 'cliff' || r.kind === 'cave') return 'cliff'; if (r.kind === 'outcrop') return 'block';
  // (a landform or a piece of masonry is budgeted by its size as a boulder is, and over 12 m as a cliff piece)
  if (r.kind === 'landform' || r.kind === 'masonry') { const m = Math.max(r.form.width, r.form.height, r.form.depth); return m < 1 ? 'stone' : m < 4 ? 'boulder' : m <= 12 ? 'block' : 'cliff'; }
  // (dripstone has no depth: it is as large as its column is tall, or as its stalagmite is wide if that is more)
  // (a cluster or a fringe, several growths in one piece, is held to a block's budgets: set by the owner on 2026-11-28)
  if (r.kind === 'dripstone' && (r.form.group ?? 1) > 1) return 'block';
  if (r.kind === 'dripstone') { const m = Math.max(r.form.height * 1.3, 1.3 * r.form.width); return m < 1 ? 'stone' : m < 4 ? 'boulder' : 'block'; } const m = Math.max(r.form.width, r.form.height, r.form.depth); return m < 1 ? 'stone' : m < 4 ? 'boulder' : 'block'; };

/** The owner's budgets (PLAN.md, section 5): triangles at each of the four levels, and the side of level 0's maps in
 * pixels. Level 0 was doubled by the owner on 2026-12-01 (rounder outlines and real edges close up); the lower
 * levels are as they were. A block's and a cliff's maps went from 2048 to 4096 the same day. */
export const BUDGET: Record<SizeClass, { triangles: readonly [number, number, number, number]; map: number }> = {
  stone: { triangles: [2400, 400, 120, 40], map: 512 },
  boulder: { triangles: [8000, 1200, 350, 80], map: 1024 },
  block: { triangles: [16000, 2500, 700, 150], map: 4096 },
  cliff: { triangles: [24000, 4000, 1200, 250], map: 4096 },
};

/** The side of a level's maps, pixels: half the level above's, and never over 128 at the lowest level (which is
 * drawn a few dozen pixels tall, and must fit the budget for the lowest level alone). */
export const mapSize = (size: SizeClass, level: number) => (level >= 3 ? Math.min(128, BUDGET[size].map >> 3) : BUDGET[size].map >> level);

/** One piece of a recipe's kit: its name, where its middle lies along the formation (metres), and whether its ends
 * turn back into the hill (a piece to stand by itself or end a row) or are joints (a piece to stand in a row). */
export interface KitPiece { name: string; at: number; turned: boolean;
  /** One of a set of stones from one recipe: which (0 the first). Each has a seed of its own. */
  set?: number;
  /** A cliff kit's piece for a row above the first: which row (1 the second), and how far higher and further back
   * in the rock it is cut than the first row's, metres (the rise and set-back standLine() stands that row at). */
  tier?: number; up?: number; back?: number;
  /** What the piece is for: a wall stands in a row; a cap is a wall for the rim of a face, its top rounding over and
   * falling back into the ground behind; a nose ends a row; a corner is a half-round buttress for an outward bend.
   * A cave's pieces are listed in cave.ts: a mouth, a tunnel, bends, a fork, chambers, a rise, a squeeze, an end. */
  role: 'wall' | 'cap' | 'nose' | 'corner' | 'mouth' | 'tunnel' | 'bend-left' | 'bend-right' | 'fork' | 'chamber' | 'pillar' | 'rise' | 'squeeze' | 'end' | 'stalagmite' | 'stalactite' | 'column' | 'cluster' | 'fringe' | 'shape' | 'corner-wall' | 'tower' | 'battlement' | 'slit' | 'gate' }

/** The pieces a recipe gives. A boulder, or a cliff of one variant, is one piece called "piece". A cliff of several
 * is a kit: its walls ("wall-a", "wall-b", ...), cut side by side from the formation so each joins the next exactly,
 * a "cap", a "nose" and a "corner". */
export function kitOf(r: Recipe): KitPiece[] {
  // (a cave's pieces, the straight-through ones first in an order that makes a cave walked from mouth to end; each is
  // read at its own place along the cave, well apart, so that no two wander alike)
  if (r.kind === 'cave') return (['mouth', 'tunnel', 'chamber', 'pillar', 'squeeze', 'rise', 'end', 'bend-left', 'bend-right', 'fork'] as const).map((role, i): KitPiece => ({ name: role, at: i * 1.7 * r.form.depth, turned: false, role }));
  // (dripstone's forms, set a little apart for looking at together: the single growths, or with `group` above 1 the
  // pieces of several growths)
  if (r.kind === 'dripstone') return ((r.form.group ?? 1) > 1 ? (['cluster', 'fringe'] as const) : (['stalagmite', 'stalactite', 'column'] as const)).map((role, i): KitPiece => ({ name: role, at: i * 4.5 * r.form.width, turned: false, role }));
  // (worked stone: the pieces of a wall, set apart for looking at together)
  if (r.kind === 'masonry' && (r.form.shape ?? 'kit') === 'kit') return ([['wall', 'wall'], ['corner', 'corner-wall'], ['tower', 'tower'], ['battlement', 'battlement'], ['slit', 'slit'], ['gate', 'gate']] as const).map(([name, role], i): KitPiece => ({ name, at: i * 1.4 * r.form.width, turned: false, role }));
  const n = Math.round(r.form.variants ?? 1);
  // (a set of stones: the same recipe from several seeds, side by side)
  if (n > 1 && r.kind !== 'cliff') return Array.from({ length: n }, (_, i): KitPiece => ({ name: 'abcd'[i], at: i * 1.5 * r.form.width, turned: true, role: r.kind === 'landform' ? 'shape' : 'nose', set: i }));
  if (n <= 1) return [{ name: 'piece', at: 0, turned: true, role: r.kind === 'landform' || r.kind === 'masonry' ? 'shape' : 'nose' }];
  const W = r.form.width, walls = Array.from({ length: n }, (_, i): KitPiece => ({ name: `wall-${'abcd'[i]}`, at: i * W, turned: false, role: 'wall' }));
  // (the cap is cut next along from the last wall, so it joins that wall exactly; the nose and the corner further on)
  const first: KitPiece[] = [...walls, { name: 'cap', at: n * W, turned: false, role: 'cap' }, { name: 'nose', at: (n + 2) * W, turned: true, role: 'nose' }, { name: 'corner', at: (n + 4) * W, turned: true, role: 'corner' }];
  // A tall face: for each row above the first, the walls, the nose and the corner again, each cut from the same place
  // along the formation but higher in it by the row's rise and further back by its set-back, which are standLine()'s
  // (three quarters of a height up and a third of a depth back a row). Stood there, each row's beds, joints and colour
  // bands are the rock's own carried on from the row below, not the first row's again. standLine() slides every
  // other row half a step along (0.45 of a width at its usual step), so that no joint between two pieces runs up
  // through two rows; those rows' walls and nose are cut as far along again, so each is the rock above the piece it
  // stands over. (A corner stands at its bend in every row, so it is not.) No cap: a cap is for the rim, which a row
  // of any height may be. Columnar rock has none: its columns run straight up through every row already.
  const tiers = (r.fabric.columns ?? 0) > 0 ? 1 : Math.round(r.form.tiers ?? 1), above: KitPiece[] = [];
  for (let t = 1; t < tiers; t++) for (const p of first) if (p.role !== 'cap') above.push({ ...p, name: `${p.name}@${t}`, at: p.at + (t & 1 && p.role !== 'corner' ? 0.45 * W : 0), tier: t, up: t * 0.75 * r.form.height, back: (t * r.form.depth) / 3 });
  return [...first, ...above];
}

/**
 * One recipe's shape in another recipe's rock: the first recipe (a sea stack, an arch, a wall) with the second's
 * kind of rock put on it (marble, shale, gneiss). The shape keeps its form, its seed and the sizes of its own blocks;
 * from the rock it takes
 *   surface   what the rock is: colours, banding, speckle, sheen, pits, veins, pebbles and the rest. The covers stay
 *             the shape's own (moss, snow, wet, varnish, salt, soot, lichen, the water line), since they come of
 *             where a rock stands and not of what it is: a sea stack keeps its tide line in any rock
 *   fabric    how the beds lie and how regular the joints are (dip, strike, the angle between the joint sets, how
 *             unequal, wandering and persistent they are), and how thin the beds are beside the joints' spacing, so
 *             a thin-bedded rock stays thin-bedded on a shape whose blocks are larger than the rock's own
 *   weather   rounding, opening of joints, recess of soft beds, solution
 *   break     roughness
 * each only where the shape's kind has that field, and kept within that field's range. Nothing else is touched.
 */
/** The fields of a surface that are covers lying on the rock, not the rock itself. */
export const COVERS: readonly string[] = ['moss', 'snow', 'wet', 'varnish', 'salt', 'soot', 'lichen', 'lichenSize', 'waterline', 'tide', 'splash', 'barnacles', 'mussels', 'algae', 'coralline', 'silt', 'crust'];
export function dress(shape: Recipe, rock: Recipe): Recipe {
  const mine = schema(shape.kind), from = normalise(rock), now = normalise(shape), made = JSON.parse(JSON.stringify(shape)) as Recipe, out = made as unknown as Record<Layer, Record<string, unknown>>;
  const fit = (layer: Layer, key: string, value: unknown) => {
    const f = mine[layer].find((x) => x.key === key);
    if (!f || value === undefined) return;
    (out[layer] ??= {})[key] = typeof value === 'number' ? Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, f.type === 'int' ? Math.round(value) : +value.toFixed(3))) : value;
  };
  // (the surface is the rock's, and a field the rock does not set goes back to none; the shape's covers are kept)
  const covers = Object.fromEntries(Object.entries(shape.surface ?? {}).filter(([key]) => COVERS.includes(key)));
  out.surface = {};
  for (const [key, value] of Object.entries(rock.surface ?? {})) if (!COVERS.includes(key)) fit('surface', key, value);
  Object.assign(out.surface, covers);
  const fabric = from.fabric as unknown as Record<string, number | undefined>, weather = from.weather as unknown as Record<string, number | undefined>;
  for (const key of ['bedVary', 'dip', 'strike', 'jointAngle', 'jointVary', 'wander', 'persist', 'lean']) fit('fabric', key, fabric[key]);
  if (fabric.beds && fabric.jointA && now.fabric.jointA) fit('fabric', 'beds', now.fabric.jointA * (fabric.beds / fabric.jointA));
  for (const key of ['round', 'open', 'recess', 'solution']) fit('weather', key, weather[key]);
  fit('break', 'rough', from.break?.rough);
  return made;
}

