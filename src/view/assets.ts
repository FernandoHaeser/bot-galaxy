import pressStart from "../../assets/press-start-2p-latin-400-normal.woff2";
import vt323 from "../../assets/vt323-latin-400-normal.woff2";
import { createField } from "../scene/field";
import { createNoiseVolume } from "../scene/noiseVolume";
import type { SceneAssets } from "../scene/GalaxyScene";

const FONT_SOURCES: Array<[string, string]> = [
  ["Press Start 2P", pressStart],
  ["VT323", vt323],
];

let registered: FontFace[] = [];

export async function registerFonts(): Promise<void> {
  if (registered.length) return;
  const faces = FONT_SOURCES.map(([family, source]) => new FontFace(family, `url(${source})`, { weight: "400", style: "normal" }));
  await Promise.all(faces.map((face) => face.load()));
  faces.forEach((face) => activeDocument.fonts.add(face));
  registered = faces;
}

export function unregisterFonts(): void {
  registered.forEach((face) => activeDocument.fonts.delete(face));
  registered = [];
}

export function createAssets(): SceneAssets {
  return { field: createField(), noise: createNoiseVolume() };
}

export function disposeAssets(assets: SceneAssets): void {
  assets.field.dispose();
  assets.noise.dispose();
}
