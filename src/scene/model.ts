import { createLayoutModel, type LayoutModel } from "./layout";
import { createOrbitModel, type OrbitModel } from "./orbits";
import { createRegionModel, type RegionModel } from "./regions";
import { createShaders, type Shaders } from "./shaders";
import type { SceneBot } from "./types";

export interface SceneModel {
  bots: SceneBot[];
  botCount: number;
  orbit: OrbitModel;
  layout: LayoutModel;
  regions: RegionModel;
  shaders: Shaders;
}

export function createSceneModel(bots: SceneBot[], counts: number[]): SceneModel {
  const orbit = createOrbitModel(bots.length, counts);
  const regions = createRegionModel(bots);
  return {
    bots,
    botCount: bots.length,
    orbit,
    layout: createLayoutModel(orbit),
    regions,
    shaders: createShaders(regions.glsl, orbit.glsl, bots.length),
  };
}
