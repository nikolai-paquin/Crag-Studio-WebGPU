// @crag/three: built rocks as three.js objects, and the stage they are shown on. three.js is a peer dependency.
export { createKit, createRock, standRock, SHOWS, type Place, type RockObject, type RockOptions, type Show } from './rock';
export { closeUp, texelOf, type CloseUp, type DetailOptions } from './detail';
export { loadRock, type LoadedLevel, type LoadedPiece, type LoadedRock, type LoadOptions } from './load';
export { standMany, type Many, type ManyOptions } from './many';
export { createRenderer, finished, type RendererOptions } from './renderer';
export { createStage, LIGHTINGS, type Lighting, type Stage, type StageOptions, type View } from './stage';
export { createEffects, EFFECTS, SETTLE, type EffectPipeline, type Effects } from './effects';
export { createFoot, type Foot, type FootOptions } from './foot';
export { lay, type Layer } from './layers';
export { disposeObject, disposeMaterial } from './dispose';
export { createColumnField, type ColumnField, type ColumnFieldOptions } from './columns';
export { createGroundMaterial, createScatter, type GroundMaterial, type GroundMaterialOptions, type Scatter, type ScatterOptions } from './ground';
export { createCaustics, type Caustics, type CausticsOptions } from './caustics';
