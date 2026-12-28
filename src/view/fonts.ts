import pressStart from "../../assets/press-start-2p-latin-400-normal.woff2";
import vt323 from "../../assets/vt323-latin-400-normal.woff2";

const FONT_SOURCES: Array<[string, string]> = [
  ["Press Start 2P", pressStart],
  ["VT323", vt323],
];

const registered = new Map<Document, FontFace[]>();

export async function registerFonts(doc: Document): Promise<void> {
  if (registered.has(doc)) return;
  const FontFaceClass = (doc.defaultView ?? window).FontFace;
  const faces = FONT_SOURCES.map(([family, source]) => new FontFaceClass(family, `url(${source})`, { weight: "400", style: "normal" }));
  registered.set(doc, faces);
  try {
    await Promise.all(faces.map((face) => face.load()));
  } catch (error) {
    registered.delete(doc);
    throw error;
  }
  if (registered.get(doc) !== faces) return;
  faces.forEach((face) => doc.fonts.add(face));
}

export function unregisterFonts(doc?: Document): void {
  const targets = doc ? [doc] : [...registered.keys()];
  for (const target of targets) {
    registered.get(target)?.forEach((face) => target.fonts.delete(face));
    registered.delete(target);
  }
}
