import { createField } from "../scene/field";
import { createNoiseVolume } from "../scene/noiseVolume";
import type { SceneAssets } from "../scene/GalaxyScene";

export function createAssets(): SceneAssets {
  return { field: createField(), noise: createNoiseVolume() };
}

export function disposeAssets(assets: SceneAssets): void {
  assets.field.dispose();
  assets.noise.dispose();
}
