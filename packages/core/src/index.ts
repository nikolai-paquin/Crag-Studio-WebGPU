// @crag/core: a recipe in, closed meshes with levels of detail and baked maps out. No three.js, no DOM.
export * from './recipe';
export { fieldUi } from './labels';
export { createRandom, type Random } from './random';
export { bakeShare, build, buildWith, fingerprint, type BakeTask, type BuildOptions, type Level, type Piece, type Rock } from './build';
export type { BakedShare } from './bake';
export type { Maps } from './bake';
export { closed, flatShare, silhouette, type Closed } from './check';
export { heightAt, stand, standCave, standLine, standMask, type CaveMouth, type Land, type LineOptions, type Mask, type MaskOptions, type Standing, type StandOptions, type StandPiece } from './stand';
export { CAVE_ROLES, type CaveRole, type Port } from './cave';
export { DRIP_ROLES, type DripRole } from './dripstone';
export { GROWN } from './shape';
export { collide, hull, type Collision } from './hull';
export { buildGround, type Ground, type GroundOptions } from './ground';
export { grain, type Grain } from './grain';
